//! Resume Gemini recognition from immutable, checkpointed spans of the local WAV journal.
use crate::{auth::AuthManager, sync_client::connector_endpoint};
use anyhow::{anyhow, bail, ensure, Context, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    cell::OnceCell,
    future::Future,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, OnceLock,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;
use vox_meeting_store::{MeetingState, Segment, Source, Store};
const TRANSCRIPTIONS: &str = "/v1/connector-accounts/meetings/transcriptions/chunk";
const FRAMES: u64 = 30 * 16000;
const LONG_FRAMES: u64 = 300 * 16000;

// The first preview doubles as a capability probe. Pin the result per track so
// restart/retry always hits the same cache keys, including pre-upgrade jobs.
fn window(path: &Path, offset: u64) -> u64 {
    if offset > 0 && path.with_extension("long-windows").exists() {
        LONG_FRAMES
    } else {
        FRAMES
    }
}
#[derive(Deserialize)]
struct Response {
    #[serde(default)]
    max_clip_seconds: u64,
    segments: Vec<Segment>,
}

async fn cancelable<F: Future>(stop: &AtomicBool, work: F) -> Result<F::Output> {
    tokio::select! {
        biased;
        _ = async {
            while !stop.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        } => bail!("Transcription stopped; temporary audio was kept"),
        result = work => Ok(result),
    }
}

#[derive(Debug)]
struct ProviderUnavailable;
impl std::fmt::Display for ProviderUnavailable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Transcription failed (502 Bad Gateway)")
    }
}
impl std::error::Error for ProviderUnavailable {}

#[derive(Debug)]
struct Unreachable;
impl std::fmt::Display for Unreachable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Could not reach Vox transcription")
    }
}
impl std::error::Error for Unreachable {}

async fn upload(auth: &AuthManager, owner: &str, audio: Vec<u8>) -> Result<Response> {
    let jwt = auth
        .connector_access_token_for(Some(owner))
        .await
        .map_err(|message| {
            // Auth reports transport and rejected refreshes separately. Never
            // substitute local speech for a rejected or changed account.
            if message.starts_with("session refresh failed: ") {
                anyhow::Error::new(Unreachable)
            } else {
                anyhow::Error::msg(message)
            }
        })?;
    let url = connector_endpoint(&auth.config().connector_api_url, TRANSCRIPTIONS)
        .map_err(anyhow::Error::msg)?;
    post_clip(url, &jwt, audio).await
}

async fn post_clip(url: url::Url, jwt: &str, audio: Vec<u8>) -> Result<Response> {
    static CLIENT: OnceLock<Result<reqwest::Client, reqwest::Error>> = OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(12))
                .redirect(reqwest::redirect::Policy::none())
                .build()
        })
        .as_ref()
        .map_err(|_| anyhow!("Could not start the transcription client"))?;
    let long = audio.len() > 44 + 2 * FRAMES as usize;
    let response = client
        .post(url)
        .bearer_auth(jwt)
        .header("x-vox-word-times", "1")
        .header(reqwest::header::CONTENT_TYPE, "audio/wav")
        .timeout(Duration::from_secs(100))
        .body(audio)
        .send()
        .await
        .map_err(|_| Unreachable)?;
    if long && matches!(response.status().as_u16(), 400 | 413 | 504) {
        return Err(ProviderUnavailable.into());
    }
    if matches!(response.status().as_u16(), 408 | 429 | 503 | 504) {
        return Err(Unreachable.into());
    }
    if response.status() == reqwest::StatusCode::BAD_GATEWAY {
        if let Ok(body) = response.json::<serde_json::Value>().await {
            if body["error"] == "transcription_unavailable" {
                return Err(ProviderUnavailable.into());
            }
        }
        return Err(Unreachable.into());
    }
    ensure!(
        response.status().is_success(),
        "Transcription failed ({})",
        response.status()
    );
    response
        .json::<Response>()
        .await
        .map_err(|_| anyhow!("Invalid transcript"))
}

// Use the same authenticated timed Gemini route, without creating a capture
// job, checkpoint, translation request or saved meeting.
pub(crate) async fn benchmark(auth: &AuthManager, owner: &str, wav: Vec<u8>) -> Result<String> {
    Ok(benchmark_text(upload(auth, owner, wav).await?))
}

fn benchmark_text(response: Response) -> String {
    response
        .segments
        .into_iter()
        .map(|s| s.text)
        .collect::<Vec<_>>()
        .join(" ")
}

// Only read PCM up to the durable checkpoint. The writer can be updating the header.
fn clip(path: &Path, offset: u64, frames: u64) -> Result<Vec<u8>> {
    ensure!(frames > 0 && frames <= LONG_FRAMES, "Invalid clip length");
    let mut file = std::fs::File::open(path)?;
    let bytes = (frames * 2) as u32;
    let mut wav = vec![0; 44 + bytes as usize];
    file.read_exact(&mut wav[..44])?;
    wav[4..8].copy_from_slice(&(bytes + 36).to_le_bytes());
    wav[40..44].copy_from_slice(&bytes.to_le_bytes());
    file.seek(SeekFrom::Start(44 + offset * 2))?;
    file.read_exact(&mut wav[44..])?;
    Ok(wav)
}

fn recognize(
    app: &AppHandle,
    owner: &str,
    source: Source,
    path: &Path,
    range: std::ops::Range<u64>,
    stop: &AtomicBool,
    fallback: Option<&OnceCell<PathBuf>>,
) -> Result<Vec<Segment>> {
    let (offset, frames) = (range.start, range.end - range.start);
    let mut send = |wav| {
        let auth = app.state::<AuthManager>();
        let reply = tokio::runtime::Handle::current()
            .block_on(cancelable(stop, upload(&auth, owner, wav)))??;
        if offset == 0 && reply.max_clip_seconds >= 300 {
            std::fs::write(path.with_extension("long-windows"), [])?;
        }
        Ok(reply.segments)
    };
    let mut local = |wav: &[u8]| {
        let model = fallback.context("Missing local engine")?;
        if model.get().is_none() {
            let models = crate::meeting_models::model_dir(app).map_err(anyhow::Error::msg)?;
            let installed = vox_meeting_models::verify_base(&models)?.context(
                "Gemini unavailable. Install Whisper Base or retry when connected. Audio retained.",
            )?;
            let _ = model.set(installed);
        }
        vox_meeting_recorder::embedded::supervised_clip(
            &std::env::current_exe()?,
            model.get().context("Whisper Base is missing")?,
            path.parent().context("Missing capture folder")?,
            wav,
            source.as_str(),
            stop,
        )
    };
    let mut engines = Engines {
        send: &mut send,
        local: fallback.map(|_| &mut local as &mut Local<'_>),
        offline: fallback.is_some_and(|cell| cell.get().is_some()),
    };
    resume_clip(source, path, offset, frames, stop, &mut engines)
}

type Local<'a> = dyn FnMut(&[u8]) -> Result<Vec<Segment>> + 'a;

struct Engines<'a> {
    send: &'a mut dyn FnMut(Vec<u8>) -> Result<Vec<Segment>>,
    local: Option<&'a mut Local<'a>>,
    offline: bool,
}

impl Engines<'_> {
    fn run(&mut self, wav: Vec<u8>, frames: u64, stop: &AtomicBool) -> Result<Vec<Segment>> {
        let Some(local) = &mut self.local else {
            return (self.send)(wav);
        };
        if !self.offline {
            match (self.send)(wav.clone()) {
                // Retain the normal split/retry strategy for a rejected provider span.
                Err(e)
                    if e.is::<Unreachable>()
                        || (e.is::<ProviderUnavailable>() && frames < 5 * 16000) =>
                {
                    self.offline = true;
                }
                result => return result,
            }
        }
        ensure!(!stop.load(Ordering::SeqCst), "Transcription cancelled");
        local(&wav)
    }
}

#[cfg(test)]
fn cached_clip(
    source: Source,
    path: &Path,
    offset: u64,
    frames: u64,
    stop: &AtomicBool,
    mut send: impl FnMut(Vec<u8>) -> Result<Vec<Segment>>,
) -> Result<Vec<Segment>> {
    resume_clip(
        source,
        path,
        offset,
        frames,
        stop,
        &mut Engines {
            send: &mut send,
            local: None,
            offline: false,
        },
    )
}

fn resume_clip(
    source: Source,
    path: &Path,
    offset: u64,
    frames: u64,
    stop: &AtomicBool,
    engines: &mut Engines<'_>,
) -> Result<Vec<Segment>> {
    ensure!(!stop.load(Ordering::SeqCst), "Transcription cancelled");
    let dir = path
        .parent()
        .ok_or_else(|| anyhow!("Missing capture folder"))?;
    let mut wav = clip(path, offset, frames)?;
    let mut hash = Sha256::new();
    hash.update(&wav);
    let mut reference = None;
    if source == Source::Mic {
        let system = dir.join("system.wav");
        if let Ok(metadata) = system.metadata() {
            let available = (metadata.len().saturating_sub(44) / 2)
                .saturating_sub(offset)
                .min(frames);
            if available > 0 {
                let playback = clip(&system, offset, available)?;
                hash.update(&playback);
                reference = Some(playback);
            }
        }
    }
    let cache = dir.join(format!(
        "gemini-v1-{}-{offset}-{:x}.json",
        source.as_str(),
        hash.finalize()
    ));
    let valid = |turns: &Vec<Segment>| {
        turns.iter().all(|s| {
            s.end_ms <= frames.div_ceil(16) && s.start_ms < s.end_ms && !s.text.trim().is_empty()
        }) && turns
            .windows(2)
            .all(|pair| pair[0].start_ms <= pair[1].start_ms)
    };
    let mut segments: Vec<Segment> = if let Some(saved) = std::fs::read(&cache)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .filter(valid)
    {
        saved
    } else {
        // Remember a rejected span so a restart resumes its unfinished children.
        // Split on whole milliseconds, at most three levels for a 30s clip.
        let split = cache.with_extension("split");
        let attempt = || -> Result<Vec<Segment>> {
            if let Some(playback) = reference {
                if let Some(clean) =
                    vox_meeting_recorder::processing::clean_chunk(dir, &wav, &playback, stop)?
                {
                    wav = clean;
                }
            }
            if wav[44..].iter().all(|b| *b == 0) {
                Ok(vec![])
            } else {
                engines.run(wav, frames, stop)
            }
        };
        let completed = if split.exists() && frames >= 5 * 16000 {
            None
        } else {
            match attempt() {
                Ok(turns) => Some(turns),
                Err(e) if frames >= 5 * 16000 && e.is::<ProviderUnavailable>() => {
                    std::fs::write(&split, [])?;
                    None
                }
                Err(e) => return Err(e),
            }
        };
        let result = if let Some(turns) = completed {
            turns
        } else {
            let mid = frames / 32 * 16;
            let mut turns = resume_clip(source, path, offset, mid, stop, engines)?;
            turns.extend(resume_clip(
                source,
                path,
                offset + mid,
                frames - mid,
                stop,
                engines,
            )?);
            // Children return meeting times. Parent caches are clip-relative.
            for turn in &mut turns {
                turn.start_ms -= offset / 16;
                turn.end_ms -= offset / 16;
            }
            turns
        };
        ensure!(valid(&result), "Invalid clip transcript");
        // Never store a local or mixed transcript in the Gemini cache.
        if !engines.offline {
            let tmp = cache.with_extension(Uuid::new_v4().to_string());
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options.open(&tmp)?;
            file.write_all(&serde_json::to_vec(&result)?)?;
            file.sync_all()?;
            std::fs::rename(tmp, cache)?;
        }
        result
    };
    for segment in &mut segments {
        segment.start_ms += offset / 16;
        segment.end_ms += offset / 16;
    }
    Ok(segments)
}

pub(crate) fn infer(
    app: &AppHandle,
    owner: &str,
    source: Source,
    path: &Path,
    stop: &AtomicBool,
    fallback: &OnceCell<PathBuf>,
) -> Result<Vec<Segment>> {
    let frames = std::fs::metadata(path)?.len().saturating_sub(44) / 2;
    ensure!(
        frames > 0 && frames <= 7200 * 16000,
        "Invalid capture length"
    );
    let mut turns = vec![];
    let mut offset = 0;
    while offset < frames {
        let count = window(path, offset).min(frames - offset);
        turns.extend(recognize(
            app,
            owner,
            source,
            path,
            offset..offset + count,
            stop,
            Some(fallback),
        )?);
        offset += count;
    }
    Ok(turns)
}

pub(crate) fn preview(
    app: AppHandle,
    owner: String,
    root: PathBuf,
    account: Uuid,
    id: Uuid,
    stop: Arc<AtomicBool>,
) {
    // Each track owns its own cursor and retry delay. An unavailable lane
    // must not stall the other one. Store updates are serialized by jobs.lock.
    for source in [Source::System, Source::Mic] {
        let (app, owner, root, stop) = (app.clone(), owner.clone(), root.clone(), stop.clone());
        tauri::async_runtime::spawn(async move {
            let mut offset = 0;
            let mut drafts = Vec::new();
            let mut delay = 2;
            loop {
                tokio::time::sleep(Duration::from_secs(delay)).await;
                if stop.load(Ordering::SeqCst) {
                    return;
                }
                let Ok(store) = Store::open(&root, account) else {
                    return;
                };
                let Ok(meeting) = store.get(id) else { return };
                if !matches!(
                    meeting.state,
                    MeetingState::Prepared | MeetingState::Recording
                ) {
                    return;
                }
                let available = match source {
                    Source::Mic => meeting.mic_frames,
                    Source::System => meeting.system_frames,
                };
                let path = store
                    .recording_path(id)
                    .join(format!("{}.wav", source.as_str()));
                let count = window(&path, offset);
                if available < offset + count {
                    continue;
                }
                // Wait for the other lane's checkpoint before echo cancellation if present.
                if source == Source::Mic
                    && meeting.system_frames > 0
                    && meeting.system_frames < offset + count
                    && available < offset + 2 * count
                {
                    continue;
                }
                let handle = app.clone();
                let user = owner.clone();
                let cancel = stop.clone();
                let result = tauri::async_runtime::spawn_blocking(move || {
                    recognize(
                        &handle,
                        &user,
                        source,
                        &path,
                        offset..offset + count,
                        &cancel,
                        None,
                    )
                })
                .await;
                let Ok(Ok(turns)) = result else {
                    delay = (delay * 2).min(60);
                    continue;
                };
                if stop.load(Ordering::SeqCst) {
                    return;
                }
                delay = 2;
                offset += count;
                if turns.is_empty() {
                    continue;
                }
                drafts.extend(turns);
                if store.preview_track(id, source, &drafts).is_err() {
                    return;
                }
                let _ = app.emit("meeting-changed", id.to_string());
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires VOX_DUAL_FIXTURE containing independent mic.wav and system.wav, verified model and worker"]
    fn offline_dual_track_worker() {
        use vox_meeting_recorder::embedded::supervised_clip;
        let dir = PathBuf::from(std::env::var_os("VOX_DUAL_FIXTURE").unwrap());
        let model = vox_meeting_models::verify_base(&dir).unwrap().unwrap();
        let stop = AtomicBool::new(false);
        let mut calls = 0;
        let mut offline = false;
        let mut results = vec![];
        for source in [Source::Mic, Source::System] {
            let path = dir.join(format!("{}.wav", source.as_str()));
            let frames = (path.metadata().unwrap().len() - 44) / 2;
            let mut engines = Engines {
                send: &mut |_| {
                    calls += 1;
                    Err(Unreachable.into())
                },
                local: Some(&mut |wav| {
                    supervised_clip(
                        &dir.join("worker"),
                        &model,
                        &dir,
                        wav,
                        source.as_str(),
                        &stop,
                    )
                }),
                offline,
            };
            let transcript = resume_clip(source, &path, 0, frames, &stop, &mut engines).unwrap();
            offline = engines.offline;
            assert!(!transcript.is_empty());
            results.push(transcript);
        }
        assert_eq!(calls, 1);
        assert_ne!(results[0][0].text, results[1][0].text);
        assert!(
            results[0][0].start_ms < results[1][0].end_ms
                && results[1][0].start_ms < results[0][0].end_ms
        );
    }

    #[test]
    fn offline_fallback_keeps_cached_windows_and_exact_source_times() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("system.wav");
        std::fs::write(&path, vec![1; 44 + 6 * FRAMES as usize]).unwrap();
        let stop = AtomicBool::new(false);
        let turn = |text: &str| {
            vec![Segment {
                start_ms: 100,
                end_ms: 600,
                text: text.into(),
            }]
        };
        let mut calls = 0;
        let mut engines = Engines {
            send: &mut |_| {
                calls += 1;
                if calls == 1 {
                    Ok(turn("Gemini"))
                } else {
                    Err(Unreachable.into())
                }
            },
            local: Some(&mut |wav| {
                assert_eq!(wav.len(), 44 + 2 * FRAMES as usize);
                Ok(turn("Whisper"))
            }),
            offline: false,
        };
        for (index, label) in ["Gemini", "Whisper", "Whisper"].into_iter().enumerate() {
            let result = resume_clip(
                Source::System,
                &path,
                index as u64 * FRAMES,
                FRAMES,
                &stop,
                &mut engines,
            )
            .unwrap();
            assert_eq!(result[0].start_ms, 100 + index as u64 * 30000);
            assert_eq!(result[0].text, label);
        }
        let cached = resume_clip(Source::System, &path, 0, FRAMES, &stop, &mut engines).unwrap();
        assert_eq!(cached[0].text, "Gemini");
        assert_eq!(calls, 2);
        let restored = cached_clip(Source::System, &path, FRAMES, FRAMES, &stop, |_| {
            Ok(turn("back online"))
        })
        .unwrap();
        assert_eq!(restored[0].text, "back online");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn cancellation_and_authorization_failures_never_switch_engines() {
        let mut engines = Engines {
            send: &mut |_| bail!("account changed"),
            local: Some(&mut |_| panic!("unexpected fallback")),
            offline: false,
        };
        assert!(engines
            .run(vec![1], 16000, &AtomicBool::new(false))
            .is_err());
        assert!(!engines.offline);
        engines.offline = true;
        assert!(engines.run(vec![1], 16000, &AtomicBool::new(true)).is_err());
    }

    #[tokio::test]
    async fn comparison_sends_only_wav_and_uses_the_timed_route() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", server.local_addr().unwrap());
        let url = connector_endpoint(&base, TRANSCRIPTIONS).unwrap();
        let audio = crate::meeting_speech::wav(&vec![1; 16000]).unwrap();
        let expected = audio.clone();
        let endpoint = tokio::spawn(async move {
            let (mut socket, _) = server.accept().await.unwrap();
            let mut bytes = Vec::new();
            while !bytes.ends_with(b"\r\n\r\n") {
                bytes.push(socket.read_u8().await.unwrap());
            }
            let headers = String::from_utf8(bytes).unwrap().to_lowercase();
            assert!(headers.starts_with(&format!("post {TRANSCRIPTIONS} ")));
            assert!(headers.contains("x-vox-word-times: 1"));
            assert!(headers.contains("content-type: audio/wav"));
            assert!(headers.contains(&format!("content-length: {}", expected.len())));
            let mut body = vec![0; expected.len()];
            socket.read_exact(&mut body).await.unwrap();
            assert_eq!(body, expected);
            let reply = r#"{"max_clip_seconds":300,"segments":[{"start_ms":0,"end_ms":500,"text":"One"},{"start_ms":500,"end_ms":1000,"text":"two"}]}"#;
            let message = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{reply}", reply.len());
            socket.write_all(message.as_bytes()).await.unwrap();
        });
        let response = post_clip(url, "fixture", audio).await.unwrap();
        endpoint.await.unwrap();
        assert_eq!(benchmark_text(response), "One two");
    }

    #[test]
    fn failed_clip_resumes_without_resending_completed_audio_or_shifting_times_twice() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("system.wav");
        std::fs::write(&path, vec![1; 44 + 2 * (FRAMES as usize + 16000)]).unwrap();
        let stop = AtomicBool::new(false);
        let send = |_: Vec<u8>| {
            Ok(vec![Segment {
                start_ms: 100,
                end_ms: 500,
                text: "kal deploy".into(),
            }])
        };
        cached_clip(Source::System, &path, 0, FRAMES, &stop, send).unwrap();
        assert!(
            cached_clip(Source::System, &path, FRAMES, 16000, &stop, |_| bail!(
                "offline"
            ))
            .is_err()
        );
        cached_clip(Source::System, &path, 0, FRAMES, &stop, |_| {
            panic!("duplicate request")
        })
        .unwrap();
        let tail = cached_clip(Source::System, &path, FRAMES, 16000, &stop, send).unwrap();
        assert_eq!(tail[0].start_ms, 30100);
        let resumed = cached_clip(Source::System, &path, FRAMES, 16000, &stop, |_| {
            panic!("duplicate tail")
        })
        .unwrap();
        assert_eq!(resumed, tail);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejected_span_resumes_only_missing_half_with_meeting_times() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("system.wav");
        std::fs::write(&path, vec![1; 44 + 4 * FRAMES as usize]).unwrap();
        let stop = AtomicBool::new(false);
        let turn = || {
            vec![Segment {
                start_ms: 100,
                end_ms: 500,
                text: "hello".into(),
            }]
        };
        let mut calls = 0;
        let first = cached_clip(Source::System, &path, FRAMES, FRAMES, &stop, |wav| {
            calls += 1;
            match calls {
                1 => Err(ProviderUnavailable.into()),
                2 => {
                    assert_eq!(wav.len(), 44 + FRAMES as usize);
                    Ok(turn())
                }
                _ => bail!("offline"),
            }
        });
        assert!(first.is_err());
        assert_eq!(calls, 3);
        let turns = cached_clip(Source::System, &path, FRAMES, FRAMES, &stop, |wav| {
            calls += 1;
            assert_eq!(wav.len(), 44 + FRAMES as usize);
            Ok(turn())
        })
        .unwrap();
        assert_eq!(calls, 4);
        assert_eq!((turns[0].start_ms, turns[1].start_ms), (30100, 45100));
        assert_eq!(
            cached_clip(Source::System, &path, FRAMES, FRAMES, &stop, |_| panic!(
                "duplicate"
            ))
            .unwrap(),
            turns
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn persistent_provider_failures_stop_at_the_minimum_clip_size() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("system.wav");
        std::fs::write(&path, vec![1; 44 + 2 * FRAMES as usize]).unwrap();
        let stop = AtomicBool::new(false);
        let mut sizes = vec![];
        for _ in 0..2 {
            let result = cached_clip(Source::System, &path, 0, FRAMES, &stop, |wav| {
                sizes.push((wav.len() - 44) / 32);
                Err(ProviderUnavailable.into())
            });
            assert!(result.unwrap_err().is::<ProviderUnavailable>());
        }
        assert_eq!(sizes, [30000, 15000, 7500, 3750, 3750]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn windows_require_per_source_capability_and_preserve_first_clip() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let mic = dir.join("mic.wav");
        assert_eq!(window(&mic, FRAMES), FRAMES);
        std::fs::write(mic.with_extension("long-windows"), []).unwrap();
        assert_eq!(window(&mic, 0), FRAMES);
        assert_eq!(window(&mic, FRAMES), LONG_FRAMES);
        assert_eq!(window(&dir.join("system.wav"), FRAMES), FRAMES);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn clip_rebuilds_lengths_and_ignores_newer_samples() {
        let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let mut data = vec![0; 44];
        data.extend([1, 2, 3, 4, 5, 6, 7, 8]);
        std::fs::write(&path, data).unwrap();
        let wav = clip(&path, 1, 2).unwrap();
        assert_eq!(&wav[44..], &[3, 4, 5, 6]);
        assert_eq!(&wav[4..8], &40u32.to_le_bytes());
        assert_eq!(&wav[40..44], &4u32.to_le_bytes());
        assert!(clip(&path, 3, 2).is_err());
        std::fs::remove_file(path).unwrap();
    }
}

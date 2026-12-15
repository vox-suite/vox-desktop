//! Resume Gemini recognition from immutable, checkpointed spans of the local WAV journal.
use crate::{auth::AuthManager, sync_client::connector_endpoint};
use anyhow::{anyhow, bail, ensure, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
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
#[derive(Deserialize)]
struct Response {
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

async fn upload(auth: &AuthManager, owner: &str, audio: Vec<u8>) -> Result<Vec<Segment>> {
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
    let jwt = auth
        .connector_access_token_for(Some(owner))
        .await
        .map_err(anyhow::Error::msg)?;
    let url = connector_endpoint(&auth.config().connector_api_url, TRANSCRIPTIONS)
        .map_err(anyhow::Error::msg)?;

    let response = client
        .post(url)
        .bearer_auth(jwt)
        .header(reqwest::header::CONTENT_TYPE, "audio/wav")
        .timeout(Duration::from_secs(100))
        .body(audio)
        .send()
        .await
        .map_err(|_| anyhow!("Could not reach Vox transcription"))?;
    ensure!(
        response.status().is_success(),
        "Transcription failed ({})",
        response.status()
    );
    Ok(response
        .json::<Response>()
        .await
        .map_err(|_| anyhow!("Invalid transcript"))?
        .segments)
}

// Only read PCM up to the durable checkpoint. The writer can be updating the header.
fn clip(path: &Path, offset: u64, frames: u64) -> Result<Vec<u8>> {
    ensure!(frames > 0 && frames <= FRAMES, "Invalid clip length");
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
    offset: u64,
    frames: u64,
    stop: &AtomicBool,
) -> Result<Vec<Segment>> {
    cached_clip(source, path, offset, frames, stop, |wav| {
        let auth = app.state::<AuthManager>();
        tokio::runtime::Handle::current().block_on(cancelable(stop, upload(&auth, owner, wav)))?
    })
}

fn cached_clip(
    source: Source,
    path: &Path,
    offset: u64,
    frames: u64,
    stop: &AtomicBool,
    send: impl FnOnce(Vec<u8>) -> Result<Vec<Segment>>,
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
        if let Some(playback) = reference {
            if let Some(clean) =
                vox_meeting_recorder::processing::clean_chunk(dir, &wav, &playback, stop)?
            {
                wav = clean;
            }
        }
        let result = if wav[44..].iter().all(|b| *b == 0) {
            vec![]
        } else {
            send(wav)?
        };
        ensure!(valid(&result), "Invalid clip transcript");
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
) -> Result<Vec<Segment>> {
    let frames = std::fs::metadata(path)?.len().saturating_sub(44) / 2;
    ensure!(
        frames > 0 && frames <= 7200 * 16000,
        "Invalid capture length"
    );
    let mut turns = vec![];
    for offset in (0..frames).step_by(FRAMES as usize) {
        turns.extend(recognize(
            app,
            owner,
            source,
            path,
            offset,
            FRAMES.min(frames - offset),
            stop,
        )?);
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
    tauri::async_runtime::spawn(async move {
        let mut offsets = [0u64; 2];
        let mut drafts = [vec![], vec![]];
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
            let mut failed = false;
            for (index, (source, available)) in [
                (Source::System, meeting.system_frames),
                (Source::Mic, meeting.mic_frames),
            ]
            .into_iter()
            .enumerate()
            {
                let offset = offsets[index];
                if available < offset + FRAMES {
                    continue;
                }
                // Wait for the other lane's checkpoint before echo cancellation if present.
                if source == Source::Mic
                    && meeting.system_frames > 0
                    && meeting.system_frames < offset + FRAMES
                    && available < offset + 2 * FRAMES
                {
                    continue;
                }
                let path = store
                    .recording_path(id)
                    .join(format!("{}.wav", source.as_str()));
                let handle = app.clone();
                let user = owner.clone();
                let cancel = stop.clone();
                let result = tauri::async_runtime::spawn_blocking(move || {
                    recognize(&handle, &user, source, &path, offset, FRAMES, &cancel)
                })
                .await;
                let Ok(Ok(turns)) = result else {
                    failed = true;
                    continue;
                };
                offsets[index] += FRAMES;
                if turns.is_empty() {
                    continue;
                }
                drafts[index].extend(turns);
                if store.preview_track(id, source, &drafts[index]).is_err() {
                    return;
                }
                let _ = app.emit("meeting-changed", id.to_string());
            }
            if !failed {
                delay = 2;
            } else {
                delay = (delay * 2).min(60);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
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

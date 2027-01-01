//! Opt-in, per-account voice profiles and single-clip transcription comparisons.
//! Neither operation opens the meeting store or reads capture files.
use crate::{auth::AuthManager, meeting_models, meeting_recording::RecordingState};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    io::Cursor,
    sync::{atomic::AtomicBool, Mutex},
    time::Instant,
};
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;
use vox_meeting_diarization::Profile;
use vox_meeting_store::now_ms;

const SERVICE: &str = "in.callvox.desktop.titanet.v1";
const RATE: usize = 16000;
const KEY_ERROR: &str = "Voice profiles unavailable. Check access to your Mac Keychain.";
static WRITER: Mutex<()> = Mutex::new(());
static RUN: Mutex<Option<(Uuid, CancellationToken)>> = Mutex::new(None);

#[tauri::command]
pub fn meeting_cancel_benchmark(run_id: String) {
    if let Ok(active) = RUN.lock() {
        if let Some((id, token)) = active.as_ref() {
            if id.to_string() == run_id {
                token.cancel()
            }
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Saved {
    id: Uuid,
    consent_ms: i64,
    profile: Profile,
}
#[derive(Serialize)]
pub struct Summary {
    id: Uuid,
    name: String,
    consent_ms: i64,
}

fn load(account: Uuid) -> Result<Vec<Saved>> {
    if !cfg!(target_os = "macos") {
        return Ok(Vec::new());
    }
    let entry = keyring::Entry::new(SERVICE, &account.to_string()).context(KEY_ERROR)?;
    match entry.get_secret() {
        Ok(bytes) => serde_json::from_slice(&bytes).context(KEY_ERROR),
        Err(keyring::Error::NoEntry) => Ok(Vec::new()),
        Err(_) => anyhow::bail!(KEY_ERROR),
    }
}
fn save(account: Uuid, voices: &[Saved]) -> Result<()> {
    ensure!(
        cfg!(target_os = "macos"),
        "Saving voices requires macOS Keychain"
    );
    let entry = keyring::Entry::new(SERVICE, &account.to_string()).context(KEY_ERROR)?;
    if voices.is_empty() {
        entry.delete_credential().context(KEY_ERROR)?;
    } else {
        entry
            .set_secret(&serde_json::to_vec(voices)?)
            .context(KEY_ERROR)?;
    }
    Ok(())
}

// No cross-account lookup or retroactive use on older queued recordings.
pub fn eligible(account: Uuid, created: i64) -> Vec<Profile> {
    load(account)
        .unwrap_or_default()
        .into_iter()
        .filter(|p| p.consent_ms > 0 && p.consent_ms < created)
        .map(|p| p.profile)
        .collect()
}
fn session(app: &AppHandle, owner: &str) -> Result<Uuid> {
    ensure!(
        app.state::<AuthManager>()
            .current_session()
            .is_some_and(|s| s.user_id == owner),
        "Account changed. Open speech tools again."
    );
    Uuid::parse_str(owner).context("Invalid account")
}
fn pcm(data: String, min: usize, max: usize) -> Result<Vec<i16>> {
    ensure!(
        data.len() <= ((max * RATE * 2).div_ceil(3)) * 4,
        "Clip is too long"
    );
    let bytes = STANDARD.decode(data).context("Invalid audio")?;
    ensure!(
        bytes.len() % 2 == 0 && (min * RATE * 2..=max * RATE * 2).contains(&bytes.len()),
        "Use a {min}–{max} second sample"
    );
    let samples: Vec<_> = bytes
        .chunks_exact(2)
        .map(|b| i16::from_le_bytes([b[0], b[1]]))
        .collect();
    ensure!(
        samples.iter().any(|s| s.unsigned_abs() > 32),
        "Choose a clip with audible speech"
    );
    Ok(samples)
}
pub(crate) fn wav(samples: &[i16]) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    let mut writer = hound::WavWriter::new(
        Cursor::new(&mut data),
        hound::WavSpec {
            channels: 1,
            sample_rate: RATE as u32,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )?;
    for s in samples {
        writer.write_sample(*s)?;
    }
    writer.finalize()?;
    Ok(data)
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    List,
    Forget {
        id: Uuid,
    },
    Enroll {
        name: String,
        audio: String,
        consent: bool,
    },
}

#[tauri::command]
pub async fn meeting_voice_profiles(
    app: AppHandle,
    account_id: String,
    operation: Operation,
) -> Result<Vec<Summary>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<Summary>> {
        let account = session(&app, &account_id)?;
        ensure!(
            cfg!(target_os = "macos"),
            "Remembering speakers requires macOS Keychain"
        );
        let _guard = WRITER.lock().map_err(|_| anyhow::anyhow!(KEY_ERROR))?;
        let mut voices = load(account)?;
        match operation {
            Operation::List => {}
            Operation::Forget { id } => {
                let before = voices.len();
                voices.retain(|p| p.id != id);
                ensure!(
                    voices.len() < before,
                    "This profile was already removed. Reopen speech tools."
                );
                session(&app, &account_id)?;
                save(account, &voices)?;
            }
            Operation::Enroll {
                name,
                audio,
                consent,
            } => {
                ensure!(consent, "Confirm the speaker's consent first");
                ensure!(voices.len() < 24, "Forget a voice before adding another");
                ensure!(
                    !app.state::<RecordingState>().busy(),
                    "Finish the current recording or transcription first"
                );
                let sample = pcm(audio, 8, 30)?;
                let root = meeting_models::model_dir(&app).map_err(anyhow::Error::msg)?;
                let model = tokio::runtime::Handle::current()
                    .block_on(vox_meeting_models::install_voice(
                        &root,
                        &AtomicBool::new(false),
                        |_, _| {},
                    ))
                    .context(
                        "Could not install the speaker model. Check your connection and retry.",
                    )?;
                app.state::<meeting_models::MeetingModelsState>()
                    .voice_installed();
                let profile = vox_meeting_diarization::enroll(&model, &name, &sample)?;
                ensure!(
                    !voices.iter().any(|p| p.profile.conflicts(&profile)),
                    "That name or a similar voice is already saved"
                );
                session(&app, &account_id)?;
                voices.push(Saved {
                    id: Uuid::new_v4(),
                    consent_ms: now_ms()?,
                    profile,
                });
                save(account, &voices)?;
            }
        }
        session(&app, &account_id)?;
        Ok(voices
            .into_iter()
            .map(|p| Summary {
                id: p.id,
                name: p.profile.name().to_owned(),
                consent_ms: p.consent_ms,
            })
            .collect())
    })
    .await
    .map_err(|_| "Could not access voice profiles")?
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct Measurement {
    text: String,
    elapsed_ms: u128,
}
#[derive(Serialize)]
pub struct Comparison {
    whisper: Measurement,
    gemini: Option<Measurement>,
    seconds: f64,
}

#[tauri::command]
pub async fn meeting_benchmark(
    app: AppHandle,
    account_id: String,
    audio: String,
    consent: bool,
    run_id: String,
) -> Result<Comparison, String> {
    let id = Uuid::parse_str(&run_id).map_err(|_| "Invalid comparison ID")?;
    let token = CancellationToken::new();
    {
        let mut active = RUN.lock().map_err(|_| "Comparison unavailable")?;
        if active.is_some() {
            return Err("A comparison is already running".into());
        }
        *active = Some((id, token.clone()));
    }
    // Stop pending downloads and uploads if the user closes the comparison.
    // A local inference already running on a blocking thread can finish privately.
    let result = tokio::select! {
        biased;
        _=token.cancelled()=>Err("Comparison cancelled".into()),
        result=run_benchmark(app,account_id,audio,consent)=>result.map_err(|e|e.to_string())
    };
    if let Ok(mut active) = RUN.lock() {
        *active = None;
    }
    result
}

async fn run_benchmark(
    app: AppHandle,
    owner: String,
    audio: String,
    consent: bool,
) -> Result<Comparison> {
    ensure!(consent, "Confirm permission to send this clip to Gemini");
    session(&app, &owner)?;
    ensure!(
        !app.state::<RecordingState>().busy(),
        "Finish the current recording or transcription first"
    );
    ensure!(
        !app.state::<meeting_models::MeetingModelsState>().busy(),
        "Finish speech setup before comparing"
    );
    let samples = pcm(audio, 1, 60)?;
    let seconds = samples.len() as f64 / RATE as f64;
    let audio = wav(&samples)?;
    let root = meeting_models::model_dir(&app).map_err(anyhow::Error::msg)?;
    let model = vox_meeting_models::install_base(&root, &AtomicBool::new(false), |_, _| {})
        .await
        .context("Could not install Whisper Base. Check your connection and retry.")?;
    if !app.state::<meeting_models::MeetingModelsState>().busy() {
        app.state::<meeting_models::MeetingModelsState>()
            .invalidate();
    }
    session(&app, &owner)?;
    let (whisper, audio) = tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let started = Instant::now();
        let text = vox_meeting_recorder::embedded::benchmark(&model, &audio)
            .context("Whisper could not read this clip")?;
        Ok((
            Measurement {
                text,
                elapsed_ms: started.elapsed().as_millis(),
            },
            audio,
        ))
    })
    .await
    .context("Local recognition failed")??;
    session(&app, &owner)?;
    let auth = app.state::<AuthManager>();
    let started = Instant::now();
    let gemini = crate::meeting_transcription::benchmark(&auth, &owner, audio)
        .await
        .ok()
        .map(|text| Measurement {
            text,
            elapsed_ms: started.elapsed().as_millis(),
        });
    session(&app, &owner)?;
    Ok(Comparison {
        whisper,
        gemini,
        seconds,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sample_limits_and_pcm_format_match_core() {
        assert!(pcm(STANDARD.encode(vec![0; RATE * 2]), 1, 60).is_err());
        assert!(pcm(STANDARD.encode(vec![1; RATE * 2 - 1]), 1, 60).is_err());
        assert!(pcm(STANDARD.encode(vec![1; RATE * 2]), 8, 30).is_err());
        let sample = pcm(STANDARD.encode(vec![1; RATE * 2]), 1, 60).unwrap();
        let data = wav(&sample).unwrap();
        assert_eq!(&data[8..16], b"WAVEfmt ");
        assert_eq!(&data[36..40], b"data");
        assert_eq!(data.len(), RATE * 2 + 44);
        let actual = hound::WavReader::new(data.as_slice())
            .unwrap()
            .into_samples::<i16>()
            .map(Result::unwrap)
            .collect::<Vec<_>>();
        assert_eq!(actual, sample);
    }

    #[test]
    fn enrollment_requires_explicit_consent_field() {
        assert!(serde_json::from_str::<Operation>(
            r#"{"kind":"enroll","name":"A","audio":"test"}"#
        )
        .is_err());
    }

    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "writes and removes a synthetic Keychain entry under a random test account"]
    fn keychain_isolation_and_revocation() {
        let owner = Uuid::new_v4();
        let profile =
            serde_json::from_value(serde_json::json!({"name":"Fixture","vector":[1.0,0.0]}))
                .unwrap();
        let saved = Saved {
            id: Uuid::new_v4(),
            consent_ms: 100,
            profile,
        };
        assert!(load(owner).unwrap().is_empty());
        save(owner, &[saved]).unwrap();
        let old = eligible(owner, 99);
        let other = eligible(Uuid::new_v4(), 101);
        let future = eligible(owner, 101);
        save(owner, &[]).unwrap();
        assert!(load(owner).unwrap().is_empty());
        assert!(old.is_empty() && other.is_empty());
        assert_eq!(future[0].name(), "Fixture");
    }
}

//! Local capture and background transcript processing.
use crate::auth::AuthManager;
use serde::Serialize;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use vox_meeting_recorder::{library, ownership::AudioOwnership, transcript};
use vox_meeting_store::{now_ms, Meeting, MeetingState, Segment, Store};

#[derive(Clone, Serialize, Default)]
pub struct Status {
    pub id: Option<Uuid>,
    pub phase: String,
    pub started_ms: i64,
    pub error: Option<String>,
    pub mic_frames: u64,
    pub system_frames: u64,
    #[serde(skip)]
    adapter_path: Option<PathBuf>,
    pub mic_gate: Option<&'static str>,
    pub mic_signal: Option<bool>,
    pub system_signal: Option<bool>,
    pub cloud_transcription: bool,
}
struct Job {
    owner: String,
    automatic: bool,
    stop: Arc<AtomicBool>,
    status: Status,
}
#[derive(Default)]
pub struct RecordingState {
    capture: Mutex<Option<Job>>,
    transcription: Mutex<Option<Job>>,
    shutting_down: AtomicBool,
    allow_exit: AtomicBool,
}

fn job_has_phase(slot: &Mutex<Option<Job>>, phases: &[&str]) -> bool {
    slot.lock()
        .map(|job| {
            job.as_ref()
                .is_some_and(|job| phases.contains(&job.status.phase.as_str()))
        })
        .unwrap_or(true)
}
impl RecordingState {
    pub fn must_wait_for_shutdown(&self) -> bool {
        self.busy() && !self.allow_exit.load(Ordering::SeqCst)
    }
    pub fn allow_exit(&self) {
        self.allow_exit.store(true, Ordering::SeqCst);
    }
    pub fn begin_shutdown(&self) -> bool {
        self.busy() && !self.shutting_down.swap(true, Ordering::SeqCst)
    }
    pub fn stop(&self) {
        for slot in [&self.capture, &self.transcription] {
            if let Ok(job) = slot.lock() {
                if let Some(job) = job.as_ref() {
                    job.stop.store(true, Ordering::SeqCst);
                }
            }
        }
    }
    pub fn transcribing(&self) -> bool {
        job_has_phase(&self.transcription, &["transcribing"])
    }
    pub fn capture_busy(&self) -> bool {
        job_has_phase(&self.capture, &["recording", "stopping"])
    }
    pub fn busy(&self) -> bool {
        self.capture_busy() || job_has_phase(&self.transcription, &["transcribing"])
    }
}
fn owner(auth: &AuthManager) -> Result<String, String> {
    auth.current_session()
        .map(|s| s.user_id)
        .ok_or("Sign in first".into())
}
pub(crate) fn root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("meeting-capture"))
}
fn finish(
    app: &AppHandle,
    slot: &Mutex<Option<Job>>,
    id: Uuid,
    phase: &str,
    error: Option<String>,
) {
    if let Ok(mut job) = slot.lock() {
        if let Some(job) = job.as_mut().filter(|j| j.status.id == Some(id)) {
            job.status.phase = phase.into();
            job.status.error = error;
        }
    }
    let _ = app.emit("meeting-changed", id.to_string());
}
#[tauri::command]
pub fn meeting_recorder_busy(state: State<'_, RecordingState>) -> bool {
    state.busy()
}

#[tauri::command]
pub async fn meeting_recording_status(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    state: State<'_, RecordingState>,
) -> Result<Status, String> {
    let owner = owner(&auth)?;
    let mut statuses = state.statuses_for_owner(&owner);
    let Some((index, _)) = statuses.iter().enumerate().min_by_key(|(_, status)| {
        (
            match status.phase.as_str() {
                "recording" | "stopping" => 0,
                "transcribing" => 1,
                _ => 2,
            },
            std::cmp::Reverse(status.started_ms),
        )
    }) else {
        return Ok(Status::default());
    };
    let mut status = statuses.swap_remove(index);
    // Status reads checkpointed counts; audio never passes through the renderer.
    if let Some(id) = status.id {
        if let Ok(store) = Store::open(
            &root(&app)?,
            Uuid::parse_str(&owner).map_err(|e| e.to_string())?,
        ) {
            if let Ok(meeting) = store.get(id) {
                status.mic_frames = meeting.mic_frames;
                status.system_frames = meeting.system_frames;
                if status.phase == "recording" {
                    let path = store.recording_path(id);
                    status.mic_gate = status.adapter_path.as_deref().map(|p| {
                        match vox_meeting_recorder::signals::Frame::read_adapter(p)
                            .filter(|f| f.joined)
                            .and_then(|f| f.muted)
                        {
                            Some(true) => "muted",
                            Some(false) => "open",
                            None => "unknown",
                        }
                    });
                    status.mic_signal = library::recent_signal(&path.join("mic.wav"));
                    status.system_signal = library::recent_signal(&path.join("system.wav"));
                }
            }
        }
    }
    Ok(status)
}
#[tauri::command]
pub async fn meeting_recording_start(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    title: String,
    cloud_transcription: Option<bool>,
) -> Result<Meeting, String> {
    start_recording(
        &app,
        owner(&auth)?,
        &title,
        None,
        false,
        cloud_transcription.unwrap_or(false),
    )
}

pub(crate) fn start_recording(
    app: &AppHandle,
    owner: String,
    title: &str,
    adapter: Option<&str>,
    automatic: bool,
    cloud_transcription: bool,
) -> Result<Meeting, String> {
    if owner != self::owner(&app.state::<AuthManager>())? {
        return Err("Account changed".into());
    }
    let account = Uuid::parse_str(&owner).map_err(|e| e.to_string())?;
    let lease = app.state::<AudioOwnership>().acquire()?;
    let dir = root(app)?.parent().unwrap().join("call-state");
    let active = |name: &str| {
        vox_meeting_recorder::signals::Frame::read(&dir.join(name)).is_some_and(|f| f.joined)
    };
    let state_path = match adapter {
        Some("slack") => Some(dir.join("slack")),
        Some("meet") => Some(dir.join("meet")),
        None if !automatic => ["meet", "slack"]
            .into_iter()
            .find(|s| active(s))
            .map(|s| dir.join(s)),
        _ => None,
    };
    #[cfg(target_os = "macos")]
    let requested = state_path
        .as_deref()
        .and_then(|p| p.file_name()?.to_str())
        .or(adapter)
        .map(str::to_owned);
    let root = root(app)?;
    let recording_state = app.state::<RecordingState>();
    let mut job = recording_state
        .capture
        .lock()
        .map_err(|_| "Recording unavailable")?;
    if job
        .as_ref()
        .is_some_and(|j| matches!(j.status.phase.as_str(), "recording" | "stopping"))
    {
        return Err("Finish the current local audio operation first".into());
    }
    let mut store = Store::open(&root, account).map_err(|e| e.to_string())?;
    let id = Uuid::new_v4();
    let started = now_ms().map_err(|e| e.to_string())?;
    let meeting = store
        .create_with_capture_mode(id, title, started, automatic, cloud_transcription)
        .map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    *job = Some(Job {
        owner: owner.clone(),
        automatic,
        stop: stop.clone(),
        status: Status {
            id: Some(id),
            phase: "recording".into(),
            adapter_path: state_path.clone(),
            started_ms: started,
            cloud_transcription,
            ..Default::default()
        },
    });
    drop(job);
    let _ = app.emit("meeting-changed", id.to_string());
    if cloud_transcription {
        crate::meeting_transcription::preview(
            app.clone(),
            owner.clone(),
            root.clone(),
            account,
            id,
            stop.clone(),
        );
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        // Recheck auth independently of renderer lifecycle and polling.
        let worker_stop = stop.clone();
        #[cfg(target_os = "macos")]
        let notification_app = handle.clone();
        #[cfg(target_os = "macos")]
        let notification_owner = owner.clone();
        let task = tauri::async_runtime::spawn_blocking(move || {
            let _lease = lease;
            let mut began = false;
            let result = (|| {
                anyhow::ensure!(
                    !worker_stop.load(Ordering::SeqCst),
                    "Recording cancelled before starting"
                );
                #[cfg(target_os = "macos")]
                let observer =
                    crate::meeting_detection::meet::observe(&dir, requested.as_deref(), !automatic);
                #[cfg(target_os = "macos")]
                let state_path = if let Some((path, _)) = &observer {
                    let state = notification_app.state::<RecordingState>();
                    if let Ok(mut current) = state.capture.lock() {
                        if let Some(job) = current.as_mut().filter(|j| j.status.id == Some(id)) {
                            job.status.adapter_path = Some(path.clone());
                        }
                    }
                    Some(path.clone())
                } else {
                    state_path
                };
                #[cfg(target_os = "macos")]
                let pid = state_path
                    .as_deref()
                    .and_then(|p| p.file_name()?.to_str())
                    .and_then(crate::meeting_detection::output_pid);
                #[cfg(not(target_os = "macos"))]
                let pid = None;
                library::record_existing_observed(
                    &root,
                    account,
                    id,
                    7200,
                    &worker_stop,
                    state_path.as_deref(),
                    pid,
                    || {
                        began = automatic;
                        #[cfg(target_os = "macos")]
                        if began
                            && self::owner(&notification_app.state::<AuthManager>()).as_ref()
                                == Ok(&notification_owner)
                        {
                            crate::desktop_notifications::started(&notification_app, id);
                        }
                    },
                )
            })();
            (result, began)
        });
        tokio::pin!(task);
        let result = loop {
            tokio::select! {
                result = &mut task => break result,
                _ = tokio::time::sleep(Duration::from_millis(200)) => {
                    if handle.state::<AuthManager>().current_session().as_ref().map(|s| &s.user_id) != Some(&owner) { stop.store(true, Ordering::SeqCst); }
                }
            }
        };
        let (error, began) = match result {
            Ok((Ok(m), began))
                if matches!(m.state, MeetingState::Captured | MeetingState::Partial) =>
            {
                (None, began)
            }
            Ok((Ok(_), began)) => (
                Some(
                    "Recording ended incompletely. Recover local audio before transcription."
                        .into(),
                ),
                began,
            ),
            Ok((Err(e), began)) => (Some(e.to_string()), began),
            Err(e) => (Some(e.to_string()), false),
        };
        #[cfg(target_os = "macos")]
        if began && self::owner(&handle.state::<AuthManager>()).as_ref() == Ok(&owner) {
            crate::desktop_notifications::ended(&handle, id, error.is_none());
        }
        #[cfg(not(target_os = "macos"))]
        let _ = began;
        finish(
            &handle,
            &handle.state::<RecordingState>().capture,
            id,
            if error.is_some() {
                "failed"
            } else {
                "captured"
            },
            error,
        );
    });
    Ok(meeting)
}
impl RecordingState {
    pub(crate) fn statuses_for_owner(&self, owner: &str) -> Vec<Status> {
        [&self.capture, &self.transcription]
            .into_iter()
            .filter_map(|slot| {
                let job = slot.lock().ok()?;
                let job = job.as_ref().filter(|job| job.owner == owner)?;
                Some(job.status.clone())
            })
            .collect()
    }

    pub(crate) fn automatic_capture_failed(&self, id: Uuid) -> bool {
        self.capture.lock().is_ok_and(|job| {
            job.as_ref().is_some_and(|j| {
                j.automatic
                    && j.status.id == Some(id)
                    && j.status.phase == "failed"
                    && !j.stop.load(Ordering::SeqCst)
            })
        })
    }
    pub(crate) fn stop_automatic_recording(&self, owner: &str) {
        if let Ok(mut job) = self.capture.lock() {
            if let Some(job) = job.as_mut().filter(|job| {
                job.automatic && job.owner == owner && job.status.phase == "recording"
            }) {
                job.stop.store(true, Ordering::SeqCst);
                job.status.phase = "stopping".into();
            }
        }
    }
    pub(crate) fn shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }
}
#[tauri::command]
pub fn meeting_recording_stop(
    auth: State<'_, AuthManager>,
    state: State<'_, RecordingState>,
) -> Result<(), String> {
    let owner = owner(&auth)?;
    for (slot, phases) in [
        (&state.capture, &["recording", "stopping"][..]),
        (&state.transcription, &["transcribing"][..]),
    ] {
        let mut job = slot.lock().map_err(|_| "Recording unavailable")?;
        if let Some(job) = job
            .as_mut()
            .filter(|job| job.owner == owner && phases.contains(&job.status.phase.as_str()))
        {
            job.stop.store(true, Ordering::SeqCst);
            if job.status.phase == "recording" {
                job.status.phase = "stopping".into();
            }
            break;
        }
    }
    Ok(())
}

#[derive(serde::Deserialize, Serialize)]
struct ModelConfig {
    binary: Option<PathBuf>,
    model: PathBuf,
}
fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("meeting-model.json"))
}
fn config(app: &AppHandle) -> Result<ModelConfig, String> {
    let path = config_path(app)?;
    if path.exists() {
        let c: ModelConfig =
            serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
                .map_err(|_| "Choose the custom speech model again")?;
        if !c.binary.as_ref().is_some_and(|p| p.is_file()) || !c.model.is_file() {
            return Err("Custom local speech model or executable is missing".into());
        }
        return Ok(c);
    }
    let model = vox_meeting_models::verify_base(&crate::meeting_models::model_dir(app)?)
        .map_err(|e| e.to_string())?
        .ok_or("Install local speech in Vox first")?;
    Ok(ModelConfig {
        binary: None,
        model,
    })
}
pub(crate) fn selected_engine(app: &AppHandle) -> Result<&'static str, String> {
    Ok(if config(app)?.binary.is_some() {
        "custom"
    } else {
        "bundled"
    })
}
pub(crate) fn activate_managed_engine(app: &AppHandle) -> Result<(), String> {
    match std::fs::remove_file(config_path(app)?) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
#[tauri::command]
pub async fn meeting_model_ready(app: AppHandle) -> bool {
    tauri::async_runtime::spawn_blocking(move || config(&app).is_ok())
        .await
        .unwrap_or(false)
}
#[tauri::command]
pub async fn meeting_model_choose(
    app: AppHandle,
    auth: State<'_, AuthManager>,
) -> Result<bool, String> {
    let initial = owner(&auth)?;
    if app
        .state::<crate::meeting_models::MeetingModelsState>()
        .busy()
    {
        return Err("Wait for speech setup to finish".into());
    }
    let Some(binary) = rfd::AsyncFileDialog::new()
        .set_title("Choose a trusted local whisper-cli executable")
        .pick_file()
        .await
    else {
        return Ok(false);
    };
    let Some(model) = rfd::AsyncFileDialog::new()
        .set_title("Choose a whisper.cpp GGML model")
        .add_filter("GGML model", &["bin"])
        .pick_file()
        .await
    else {
        return Ok(false);
    };
    if owner(&auth)? != initial {
        return Err("Account changed; selection cancelled".into());
    }
    if app
        .state::<crate::meeting_models::MeetingModelsState>()
        .busy()
    {
        return Err("Wait for speech setup to finish".into());
    }
    let c = ModelConfig {
        binary: Some(binary.path().canonicalize().map_err(|e| e.to_string())?),
        model: model.path().canonicalize().map_err(|e| e.to_string())?,
    };
    let bytes = serde_json::to_vec(&c).map_err(|e| e.to_string())?;
    let path = config_path(&app)?;
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path).map_err(|e| e.to_string())?;
    file.write_all(&bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    app.state::<crate::meeting_models::MeetingModelsState>()
        .invalidate();
    Ok(true)
}
#[tauri::command]
pub async fn meeting_transcribe(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
) -> Result<(), String> {
    let owner = owner(&auth)?;
    start_transcription(app, owner, id).await
}
pub(crate) async fn start_transcription(
    app: AppHandle,
    owner: String,
    id: Uuid,
) -> Result<(), String> {
    let auth = app.state::<AuthManager>();
    let account = Uuid::parse_str(&owner).map_err(|e| e.to_string())?;
    let root = root(&app)?;
    let config_app = app.clone();
    let config_root = root.clone();
    let c = tauri::async_runtime::spawn_blocking(move || {
        let cloud = Store::open(&config_root, account)
            .and_then(|store| store.uses_cloud_transcription(id))
            .map_err(|error| error.to_string())?;
        if cloud {
            Ok(None)
        } else {
            config(&config_app).map(Some)
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    if auth.current_session().as_ref().map(|s| &s.user_id) != Some(&owner) {
        return Err("Account changed; transcription cancelled".into());
    }
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<RecordingState>();
        let mut job = state
            .transcription
            .lock()
            .map_err(|_| "Transcription unavailable")?;
        if job
            .as_ref()
            .is_some_and(|job| job.status.phase == "transcribing")
        {
            return Err("Vox is already transcribing another meeting".into());
        }
        *job = Some(Job {
            owner: owner.clone(),
            automatic: false,
            stop: stop.clone(),
            status: Status {
                id: Some(id),
                phase: "transcribing".into(),
                started_ms: now_ms().map_err(|e| e.to_string())?,
                cloud_transcription: c.is_none(),
                ..Default::default()
            },
        });
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let worker_stop = stop.clone();
        let worker_app = handle.clone();
        let worker_owner = owner.clone();
        let retry_root = root.clone();
        let task = tauri::async_runtime::spawn_blocking(move || -> anyhow::Result<()> {
            let fallback = std::cell::OnceCell::new();
            vox_meeting_recorder::processing::finalize(
                &root,
                account,
                id,
                &worker_stop,
                |source, audio, prefix| {
                    let Some(c) = &c else {
                        return crate::meeting_transcription::infer(
                            &worker_app,
                            &worker_owner,
                            source,
                            audio,
                            &worker_stop,
                            &fallback,
                        );
                    };
                    let name = source.as_str();
                    let segments = if let Some(binary) = &c.binary {
                        transcript::transcribe(
                            binary,
                            &c.model,
                            audio,
                            prefix,
                            name,
                            &worker_stop,
                            Duration::from_secs(7200),
                        )?
                    } else {
                        vox_meeting_recorder::embedded::supervised(
                            &executable,
                            &c.model,
                            audio,
                            prefix,
                            name,
                            &worker_stop,
                            Duration::from_secs(7200),
                        )?
                    };
                    Ok(segments
                        .into_iter()
                        .map(|s| Segment {
                            start_ms: s.start_ms,
                            end_ms: s.end_ms,
                            text: s.text,
                        })
                        .collect())
                },
                || None,
                |folder, tracks, call, created| {
                    let known = crate::meeting_speech::eligible(account, created);
                    let Some(track) =
                        vox_meeting_diarization::select_for(tracks, call, !known.is_empty())
                    else {
                        return Ok(Default::default());
                    };
                    let models = crate::meeting_models::model_dir(&worker_app)
                        .map_err(anyhow::Error::msg)?;
                    let model = if c.is_none() && fallback.get().is_none() {
                        tokio::runtime::Handle::current().block_on(
                            vox_meeting_models::install_voice(&models, &worker_stop, |_, _| {}),
                        )?
                    } else {
                        // Offline transcription must never initiate network access.
                        let Some(model) = vox_meeting_models::verify_voice(&models)? else {
                            return Ok(Default::default());
                        };
                        model
                    };
                    worker_app
                        .state::<crate::meeting_models::MeetingModelsState>()
                        .voice_installed();
                    let labels = vox_meeting_diarization::identify_with_profiles(
                        &model,
                        folder,
                        track,
                        &worker_stop,
                        &known,
                    )?;
                    // A profile may have been forgotten during extraction.
                    if !known.is_empty()
                        && crate::meeting_speech::eligible(account, created).len() != known.len()
                    {
                        return vox_meeting_diarization::identify(
                            &model,
                            folder,
                            track,
                            &worker_stop,
                        );
                    }
                    Ok(labels)
                },
            )
        });
        tokio::pin!(task);
        let result = loop {
            tokio::select! {
                result = &mut task => break result,
                _ = tokio::time::sleep(Duration::from_millis(200)) => {
                    if handle.state::<AuthManager>().current_session().as_ref().map(|s| &s.user_id) != Some(&owner) { stop.store(true, Ordering::SeqCst); }
                }
            }
        };
        let error = match result {
            Ok(Ok(())) => None,
            Ok(Err(e)) => Some(e.to_string()),
            Err(e) => Some(e.to_string()),
        };
        if error.is_some() && !stop.load(Ordering::SeqCst) {
            let _ = tauri::async_runtime::spawn_blocking(move || {
                Store::open(&retry_root, account)?.defer_transcription(id, now_ms()?)
            })
            .await;
        }
        finish(
            &handle,
            &handle.state::<RecordingState>().transcription,
            id,
            if error.is_some() { "failed" } else { "ready" },
            error,
        );
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_quit_requests_wait_for_the_same_cleanup() {
        let state = RecordingState::default();
        *state.transcription.lock().unwrap() = Some(Job {
            owner: Uuid::new_v4().to_string(),
            automatic: false,
            stop: Arc::new(AtomicBool::new(false)),
            status: Status {
                phase: "transcribing".into(),
                ..Default::default()
            },
        });
        assert!(!state.capture_busy());
        assert!(state.must_wait_for_shutdown());
        assert!(state.begin_shutdown());
        state.stop();
        assert!(!state.begin_shutdown());
        assert!(state.must_wait_for_shutdown());
        assert!(state
            .transcription
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .stop
            .load(Ordering::SeqCst));
        state.allow_exit();
        assert!(!state.must_wait_for_shutdown());
    }
}

pub(crate) fn audio_cleanup_completed(app: &AppHandle, id: Uuid) {
    let owner = app
        .state::<AuthManager>()
        .current_session()
        .map(|s| s.user_id);
    let state = app.state::<RecordingState>();
    for slot in [&state.capture, &state.transcription] {
        if let Ok(mut job) = slot.lock() {
            if let Some(job) = job.as_mut().filter(|j| {
                j.status.id == Some(id)
                    && Some(&j.owner) == owner.as_ref()
                    && !matches!(
                        j.status.phase.as_str(),
                        "recording" | "stopping" | "transcribing"
                    )
            }) {
                job.status.phase = "ready".into();
                job.status.error = None;
                break;
            }
        }
    }
}

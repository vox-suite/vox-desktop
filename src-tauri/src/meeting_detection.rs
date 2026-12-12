//! Observe call activity in the native process, independently of webview visibility.
use crate::{
    auth::AuthManager,
    meeting_models::{self, MeetingModelsState},
    meeting_recording::{self, RecordingState},
};
use serde::Serialize;
use std::{
    collections::HashSet,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use uuid::Uuid;
use vox_meeting_store::Store;

#[cfg(target_os = "macos")]
mod macos;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum CallApp {
    Zoom,
    Slack,
    Chrome,
    Chromium,
    Edge,
    Brave,
    Arc,
    Firefox,
}
impl CallApp {
    fn title(self) -> &'static str {
        match self {
            Self::Zoom => "Zoom meeting",
            Self::Slack => "Slack huddle",
            Self::Chrome => "Chrome meeting",
            Self::Chromium => "Chromium meeting",
            Self::Edge => "Edge meeting",
            Self::Brave => "Brave meeting",
            Self::Arc => "Arc meeting",
            Self::Firefox => "Firefox meeting",
        }
    }
}

const START_AFTER: Duration = Duration::from_secs(2);
const END_AFTER: Duration = Duration::from_secs(20);

#[derive(Default)]
struct CallWindow {
    app: Option<CallApp>,
    first_seen: Option<Instant>,
    last_seen: Option<Instant>,
    handled: bool,
}
impl CallWindow {
    fn observe(&mut self, active: &[CallApp], now: Instant) -> bool {
        let present = self.app.is_some_and(|app| active.contains(&app));
        let expired = !present
            && self
                .last_seen
                .is_some_and(|seen| now.duration_since(seen) >= END_AFTER);
        let ended = expired && self.handled;
        if expired || (!present && !self.handled) {
            *self = Self::default();
        }
        if present && !expired {
            self.last_seen = Some(now);
        } else if self.app.is_none() {
            self.app = active.first().copied();
            if self.app.is_some() {
                self.first_seen = Some(now);
                self.last_seen = Some(now);
            }
        }
        ended
    }

    fn ready(&self, now: Instant) -> Option<CallApp> {
        self.app.filter(|_| {
            !self.handled
                && self.last_seen == Some(now)
                && self
                    .first_seen
                    .is_some_and(|seen| now.duration_since(seen) >= START_AFTER)
        })
    }
}

#[derive(Default)]
pub struct AutoMeetingState(Mutex<()>);

#[derive(Serialize)]
pub struct AutoRecordingPreference {
    supported: bool,
    enabled: bool,
}

fn account(app: &AppHandle) -> Result<Uuid, String> {
    app.state::<AuthManager>()
        .current_session()
        .ok_or("Sign in first")?
        .user_id
        .parse()
        .map_err(|_| "Invalid account identity".into())
}

fn preference_path(app: &AppHandle, account: Uuid) -> Result<PathBuf, String> {
    Ok(meeting_recording::root(app)?
        .join(account.to_string())
        .join("auto-record"))
}

fn enabled(app: &AppHandle, account: Uuid) -> Result<bool, String> {
    preference_path(app, account)?
        .try_exists()
        .map_err(|e| e.to_string())
}

fn detection_supported() -> bool {
    #[cfg(target_os = "macos")]
    return macos::supported();
    #[cfg(not(target_os = "macos"))]
    false
}

#[tauri::command]
pub fn meeting_auto_recording(app: AppHandle) -> Result<AutoRecordingPreference, String> {
    let supported = detection_supported();
    Ok(AutoRecordingPreference {
        supported,
        enabled: supported && enabled(&app, account(&app)?)?,
    })
}

#[tauri::command]
pub fn meeting_set_auto_recording(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled && !detection_supported() {
        return Err(
            "Automatic meeting recording requires macOS with Core Audio process detection".into(),
        );
    }
    let owner = account(&app)?;
    let state = app.state::<AutoMeetingState>();
    let _guard = state
        .0
        .lock()
        .map_err(|_| "Meeting recording settings unavailable")?;
    if account(&app)? != owner {
        return Err("Account changed".into());
    }
    let path = preference_path(&app, owner)?;
    if enabled {
        // Creating a zero-byte flag gives an atomic, account-scoped preference.
        let directory = path.parent().ok_or("Meeting directory unavailable")?;
        std::fs::create_dir_all(meeting_recording::root(&app)?).map_err(|e| e.to_string())?;
        vox_meeting_store::private_dir(directory).map_err(|e| e.to_string())?;
        match std::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(path)
        {
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.to_string()),
        }
    } else {
        match std::fs::remove_file(path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
        app.state::<RecordingState>()
            .stop_automatic_recording(&owner.to_string());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub(crate) async fn supervise(app: AppHandle) {
    if !macos::supported() {
        return;
    }
    let mut interval = tokio::time::interval(Duration::from_secs(1));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut previous_account = None;
    let mut call = CallWindow::default();
    let mut attempted_transcriptions = HashSet::new();
    let mut attempted_install = false;
    let mut queue_checked = false;
    let mut pending = None;
    let mut was_enabled = false;
    loop {
        interval.tick().await;
        let signed_in = account(&app).ok();
        if previous_account != signed_in {
            previous_account = signed_in;
            call = CallWindow::default();
            attempted_transcriptions.clear();
            attempted_install = false;
            queue_checked = false;
            pending = None;
            was_enabled = false;
        }
        let Some(owner) = signed_in else { continue };
        let recording = app.state::<RecordingState>();
        if recording.shutting_down() {
            break;
        }
        let active = tauri::async_runtime::spawn_blocking(macos::active_calls)
            .await
            .unwrap_or_default();
        let now = Instant::now();
        let is_enabled = {
            let state = app.state::<AutoMeetingState>();
            let Ok(_guard) = state.0.lock() else { continue };
            let is_enabled = enabled(&app, owner).unwrap_or(false);
            if !is_enabled && was_enabled {
                call = CallWindow::default();
                attempted_install = false;
            }
            let ended = call.observe(&active, now);
            if ended {
                recording.stop_automatic_recording(&owner.to_string());
            }
            if is_enabled && !recording.busy() {
                if let Some(source) = call.ready(now) {
                    let result = meeting_recording::start_recording(
                        &app,
                        owner.to_string(),
                        source.title(),
                        true,
                    );
                    // An audio lease held by Talk to Vox may free up while this call is active.
                    if result.is_ok()
                        || !app
                            .state::<vox_meeting_recorder::ownership::AudioOwnership>()
                            .in_use()
                    {
                        call.handled = true;
                    }
                }
            }
            is_enabled
        };
        if is_enabled && !was_enabled {
            crate::desktop_notifications::request_permission(&app);
        }
        was_enabled = is_enabled;

        if recording.busy() {
            queue_checked = false;
            pending = None;
        } else if !queue_checked {
            let Ok(root) = meeting_recording::root(&app) else {
                continue;
            };
            let ids = tauri::async_runtime::spawn_blocking(move || {
                // Avoid creating a library just for detection.
                if !root.join(owner.to_string()).join("jobs").is_dir() {
                    return Ok(vec![]);
                }
                let store = Store::open(&root, owner)?;
                store.recover_interrupted(vox_meeting_store::now_ms()?)?;
                store.pending_auto_transcriptions()
            })
            .await;
            if let Ok(Ok(ids)) = ids {
                pending = ids
                    .into_iter()
                    .find(|id| !attempted_transcriptions.contains(id));
                queue_checked = true;
            }
        }
        if !is_enabled && pending.is_none() {
            continue;
        }
        let model = meeting_models::meeting_model_status(
            app.clone(),
            app.state::<AuthManager>(),
            app.state::<MeetingModelsState>(),
        )
        .await;
        let Ok(model) = model else { continue };
        if account(&app).ok() != Some(owner) {
            continue;
        }
        if model.ready {
            if let Some(id) = pending {
                if meeting_recording::start_transcription(app.clone(), owner.to_string(), id)
                    .await
                    .is_ok()
                {
                    attempted_transcriptions.insert(id);
                    pending = None;
                    queue_checked = false;
                }
            }
        } else if matches!(model.phase.as_str(), "missing" | "failed" | "cancelled")
            && !attempted_install
        {
            attempted_install = meeting_models::meeting_model_install(
                app.clone(),
                app.state::<AuthManager>(),
                app.state::<MeetingModelsState>(),
            )
            .await
            .is_ok();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_stable_start_and_tolerates_short_gaps_without_restarting() {
        let now = Instant::now();
        let mut call = CallWindow::default();
        let active = [CallApp::Slack];
        assert!(!call.observe(&active, now));
        assert_eq!(call.ready(now), None);
        let after = now + START_AFTER;
        assert!(!call.observe(&active, after));
        assert_eq!(call.ready(after), Some(CallApp::Slack));
        call.handled = true;
        assert!(!call.observe(&[], after + Duration::from_secs(2)));
        assert!(!call.observe(&active, after + Duration::from_secs(3)));
        assert_eq!(call.ready(after + Duration::from_secs(3)), None);
        assert!(call.observe(&[], after + END_AFTER + Duration::from_secs(3)));
        assert!(!call.handled);
    }
}

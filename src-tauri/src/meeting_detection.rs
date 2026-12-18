//! Observe call activity in the native process, independently of webview visibility.
use crate::{
    auth::AuthManager,
    meeting_models::{self, MeetingModelsState},
    meeting_recording::{self, RecordingState},
};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;
use vox_meeting_store::Store;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub(crate) use macos::output_pid;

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
const REJOIN_AFTER: Duration = Duration::from_secs(4);

#[derive(Default)]
struct CallWindow {
    app: Option<CallApp>,
    first_seen: Option<Instant>,
    last_seen: Option<Instant>,
    absent_since: Option<Instant>,
    handled: bool,
    retry_at: Option<Instant>,
    started_id: Option<Uuid>,
}
impl CallWindow {
    fn observe(&mut self, active: &[CallApp], now: Instant) -> bool {
        let present = self.app.is_some_and(|app| active.contains(&app));
        let rejoined = present
            && self
                .absent_since
                .is_some_and(|left| now.duration_since(left) >= REJOIN_AFTER);
        let switched = !present && self.app.is_some() && !active.is_empty();
        let expired = rejoined
            || switched
            || (!present
                && self
                    .last_seen
                    .is_some_and(|seen| now.duration_since(seen) >= END_AFTER));
        let ended = expired && self.handled;
        if expired || (!present && !self.handled) {
            *self = Self::default();
        }
        if present && !expired {
            self.last_seen = Some(now);
            self.absent_since = None;
        } else if self.app.is_none() {
            self.app = active.first().copied();
            if self.app.is_some() {
                self.first_seen = Some(now);
                self.last_seen = Some(now);
            }
        } else {
            self.absent_since.get_or_insert(now);
        }
        ended
    }

    fn ready(&self, now: Instant) -> Option<CallApp> {
        self.app.filter(|_| {
            !self.handled
                && self.retry_at.is_none_or(|at| now >= at)
                && self.last_seen == Some(now)
                && self
                    .first_seen
                    .is_some_and(|seen| now.duration_since(seen) >= START_AFTER)
        })
    }
}

#[derive(Default)]
pub struct AutoMeetingState(Mutex<Option<Uuid>>);

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AutoSource {
    Zoom,
    Slack,
    Browser,
}

#[cfg(target_os = "macos")]
impl CallApp {
    fn source(self) -> AutoSource {
        match self {
            Self::Zoom => AutoSource::Zoom,
            Self::Slack => AutoSource::Slack,
            _ => AutoSource::Browser,
        }
    }
}

const ALL_SOURCES: [AutoSource; 3] = [AutoSource::Zoom, AutoSource::Slack, AutoSource::Browser];

#[derive(Serialize)]
pub struct AutoRecordingPreference {
    supported: bool,
    enabled: bool,
    sources: Vec<AutoSource>,
    skip_next: bool,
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
        .join("auto-record-assemblyai"))
}

#[derive(serde::Deserialize, Serialize)]
struct CapturePreference {
    enabled: bool,
    sources: Vec<AutoSource>,
}

impl CapturePreference {
    fn read(path: &std::path::Path) -> Result<Self, String> {
        match std::fs::read(path.with_extension("settings.json")) {
            Ok(bytes) => return serde_json::from_slice(&bytes).map_err(|error| error.to_string()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
        match std::fs::read(path.with_extension("apps.json")) {
            Ok(bytes) => Ok(Self {
                enabled: path.try_exists().map_err(|error| error.to_string())?,
                sources: serde_json::from_slice(&bytes).map_err(|error| error.to_string())?,
            }),
            // The old on-only flag used all sources. With no saved settings, use that same scope.
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self {
                enabled: true,
                sources: ALL_SOURCES.to_vec(),
            }),
            Err(error) => Err(error.to_string()),
        }
    }

    fn write(&self, path: &std::path::Path) -> Result<(), String> {
        let tmp = path.with_extension(Uuid::new_v4().to_string());
        let data = serde_json::to_vec(self).map_err(|error| error.to_string())?;
        std::fs::write(&tmp, data).map_err(|error| error.to_string())?;
        if let Err(error) = std::fs::rename(&tmp, path.with_extension("settings.json")) {
            let _ = std::fs::remove_file(&tmp);
            return Err(error.to_string());
        }
        Ok(())
    }
}

fn recording_sources(app: &AppHandle, account: Uuid) -> Result<Option<Vec<AutoSource>>, String> {
    let preference = CapturePreference::read(&preference_path(app, account)?)?;
    Ok(preference.enabled.then_some(preference.sources))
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
    let (enabled, sources) = if supported {
        let preference = CapturePreference::read(&preference_path(&app, account(&app)?)?)?;
        (preference.enabled, preference.sources)
    } else {
        (false, vec![])
    };
    let skip_next = supported
        && app
            .state::<AutoMeetingState>()
            .0
            .lock()
            .map_err(|_| "Meeting recording settings unavailable")?
            .is_some_and(|owner| account(&app).ok() == Some(owner));
    Ok(AutoRecordingPreference {
        supported,
        enabled,
        sources,
        skip_next,
    })
}

#[tauri::command]
pub fn meeting_set_auto_recording(
    app: AppHandle,
    enabled: bool,
    sources: Option<Vec<AutoSource>>,
) -> Result<(), String> {
    if enabled && !detection_supported() {
        return Err(
            "Automatic meeting recording requires macOS with Core Audio process detection".into(),
        );
    }
    let owner = account(&app)?;
    let state = app.state::<AutoMeetingState>();
    let mut skip = state
        .0
        .lock()
        .map_err(|_| "Meeting recording settings unavailable")?;
    if account(&app)? != owner {
        return Err("Account changed".into());
    }
    let path = preference_path(&app, owner)?;
    let sources = match sources {
        Some(sources) => sources,
        None => CapturePreference::read(&path)?.sources,
    };
    if sources.is_empty() || sources.len() > ALL_SOURCES.len() {
        return Err("Select at least one app for automatic recording".into());
    }
    let directory = path.parent().ok_or("Meeting directory unavailable")?;
    std::fs::create_dir_all(meeting_recording::root(&app)?).map_err(|error| error.to_string())?;
    vox_meeting_store::private_dir(directory).map_err(|error| error.to_string())?;
    CapturePreference { enabled, sources }.write(&path)?;
    if !enabled {
        if *skip == Some(owner) {
            *skip = None;
        }
        app.state::<RecordingState>()
            .stop_automatic_recording(&owner.to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn meeting_skip_next_call(app: AppHandle, skip_next: bool) -> Result<(), String> {
    let owner = account(&app)?;
    let state = app.state::<AutoMeetingState>();
    let mut skip = state
        .0
        .lock()
        .map_err(|_| "Meeting recording settings unavailable")?;
    if account(&app)? != owner {
        return Err("Account changed".into());
    }
    if skip_next && (!detection_supported() || recording_sources(&app, owner)?.is_none()) {
        return Err("Turn on automatic recording to skip a detected call".into());
    }
    *skip = skip_next.then_some(owner);
    Ok(())
}

pub(crate) async fn supervise(app: AppHandle) {
    #[cfg(target_os = "macos")]
    let detection_supported = macos::supported();
    #[cfg(target_os = "macos")]
    let slack_enabled = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    #[cfg(target_os = "macos")]
    if detection_supported {
        let enabled = slack_enabled.clone();
        std::thread::spawn(move || macos::observe_slack(enabled));
    }
    let mut interval = tokio::time::interval(Duration::from_secs(1));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut previous_account = None;
    #[cfg(target_os = "macos")]
    let mut call = CallWindow::default();
    let mut retry_after = HashMap::new();
    let mut attempted_install = false;
    let mut next_queue_check = Instant::now();
    #[cfg(target_os = "macos")]
    let mut was_enabled = false;
    loop {
        interval.tick().await;
        let signed_in = account(&app).ok();
        if previous_account != signed_in {
            previous_account = signed_in;
            #[cfg(target_os = "macos")]
            {
                slack_enabled.store(false, std::sync::atomic::Ordering::Relaxed);
                call = CallWindow::default();
                was_enabled = false;
                if let Some(mut skip) = app
                    .state::<AutoMeetingState>()
                    .0
                    .lock()
                    .ok()
                    .filter(|skip| **skip != signed_in)
                {
                    *skip = None;
                }
            }
            retry_after.clear();
            attempted_install = false;
            next_queue_check = Instant::now();
        }
        let Some(owner) = signed_in else { continue };
        let recording = app.state::<RecordingState>();
        if recording.shutting_down() {
            break;
        }
        let now = Instant::now();
        #[cfg(target_os = "macos")]
        if detection_supported {
            let active = tauri::async_runtime::spawn_blocking(|| {
                let mut apps = macos::active_calls();
                for (file, app) in [("meet", CallApp::Chrome), ("slack", CallApp::Slack)] {
                    if vox_meeting_recorder::signals::Frame::read(
                        &crate::meet_host::directory().join(file),
                    )
                    .is_some_and(|f| f.joined)
                        && !apps.contains(&app)
                    {
                        apps.insert(0, app);
                    }
                }
                apps
            })
            .await
            .unwrap_or_default();
            let is_enabled = {
                let state = app.state::<AutoMeetingState>();
                let Ok(mut skip) = state.0.lock() else {
                    continue;
                };
                let sources = recording_sources(&app, owner).unwrap_or_default();
                slack_enabled.store(
                    sources
                        .as_ref()
                        .is_some_and(|s| s.contains(&AutoSource::Slack))
                        || recording.capture_busy(),
                    std::sync::atomic::Ordering::Relaxed,
                );
                let is_enabled = sources.is_some();
                if !is_enabled && was_enabled {
                    call = CallWindow::default();
                    attempted_install = false;
                }
                let eligible: Vec<_> = active
                    .into_iter()
                    .filter(|app| {
                        sources
                            .as_ref()
                            .is_some_and(|sources| sources.contains(&app.source()))
                    })
                    .collect();
                let ended = call.observe(&eligible, now);
                if ended {
                    recording.stop_automatic_recording(&owner.to_string());
                }
                if call
                    .started_id
                    .is_some_and(|id| recording.automatic_capture_failed(id))
                {
                    call.started_id = None;
                    call.handled = false;
                    call.retry_at = Some(now + Duration::from_secs(10));
                }
                if is_enabled && !recording.capture_busy() {
                    if let Some(source) = call.ready(now) {
                        if *skip == Some(owner) {
                            *skip = None;
                            call.handled = true;
                            let _ = app.emit("meeting-skip-consumed", owner);
                        } else {
                            let result = meeting_recording::start_recording(
                                &app,
                                owner.to_string(),
                                source.title(),
                                match source {
                                    CallApp::Slack => Some("slack"),
                                    CallApp::Chrome => Some("meet"),
                                    _ => None,
                                },
                                true,
                                true,
                            );
                            if let Ok(meeting) = result {
                                call.started_id = Some(meeting.id);
                                call.handled = true;
                            } else {
                                call.retry_at = Some(now + Duration::from_secs(3));
                            }
                        }
                    }
                }
                is_enabled
            };
            if is_enabled && !was_enabled {
                crate::desktop_notifications::request_permission(&app);
            }
            was_enabled = is_enabled;
        }

        if recording.transcribing() {
            next_queue_check = now;
            continue;
        }
        if now < next_queue_check {
            continue;
        }
        next_queue_check = now + Duration::from_secs(3);
        retry_after.retain(|_, retry| *retry > now);
        let Ok(root) = meeting_recording::root(&app) else {
            continue;
        };
        let candidates = tauri::async_runtime::spawn_blocking(move || {
            if !root.join(owner.to_string()).join("jobs").is_dir() {
                return Ok::<_, anyhow::Error>((vec![], vec![]));
            }
            let store = Store::open(&root, owner)?;
            let recovered = store.recover_interrupted(vox_meeting_store::now_ms()?)?;
            let ids = store.pending_auto_transcriptions()?;
            let candidates = ids
                .into_iter()
                .filter_map(|id| {
                    let cloud = store.uses_cloud_transcription(id).ok()?;
                    Some((id, cloud))
                })
                .collect::<Vec<_>>();
            Ok((recovered, candidates))
        })
        .await;
        let Ok(Ok((recovered, candidates))) = candidates else {
            continue;
        };
        if account(&app).ok() == Some(owner) {
            for report in recovered {
                let _ = app.emit("meeting-changed", report.id.to_string());
            }
        }
        let mut available: Vec<_> = candidates
            .into_iter()
            .filter(|(id, _)| !retry_after.contains_key(id))
            .collect();
        // Fresh cloud jobs don't wait for an older local job's speech model.
        available.sort_by_key(|(_, cloud)| !*cloud);
        let Some((id, cloud)) = available.into_iter().next() else {
            continue;
        };
        if !cloud {
            let model = meeting_models::meeting_model_status(
                app.clone(),
                app.state::<AuthManager>(),
                app.state::<MeetingModelsState>(),
            )
            .await;
            let Ok(model) = model else { continue };
            if !model.ready {
                if matches!(model.phase.as_str(), "missing" | "failed" | "cancelled")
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
                continue;
            }
        }
        if account(&app).ok() == Some(owner) {
            retry_after.insert(id, now + Duration::from_secs(10));
            let _ =
                meeting_recording::start_transcription(app.clone(), owner.to_string(), id).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recording_defaults_to_enabled_but_preserves_saved_opt_out_and_app_scope() {
        let profile = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&profile).unwrap();
        let path = profile.join("auto-record-assemblyai");
        let default = CapturePreference::read(&path).unwrap();
        assert!(default.enabled);
        assert_eq!(default.sources, ALL_SOURCES);

        std::fs::write(path.with_extension("apps.json"), br#"["browser"]"#).unwrap();
        let previous = CapturePreference::read(&path).unwrap();
        assert!(!previous.enabled);
        assert_eq!(previous.sources, [AutoSource::Browser]);
        std::fs::write(&path, []).unwrap();
        assert!(CapturePreference::read(&path).unwrap().enabled);

        CapturePreference {
            enabled: false,
            sources: vec![AutoSource::Slack],
        }
        .write(&path)
        .unwrap();
        let saved = CapturePreference::read(&path).unwrap();
        assert!(!saved.enabled);
        assert_eq!(saved.sources, [AutoSource::Slack]);
        std::fs::remove_dir_all(profile).unwrap();
    }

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

    #[test]
    fn switching_apps_rearms_and_retries_without_another_disconnect() {
        let now = Instant::now();
        let mut call = CallWindow::default();
        call.observe(&[CallApp::Chrome], now);
        call.handled = true;
        let next = now + Duration::from_secs(5);
        assert!(call.observe(&[CallApp::Slack], next));
        call.retry_at = Some(next + Duration::from_secs(3));
        call.observe(&[CallApp::Slack], next + START_AFTER);
        assert_eq!(call.ready(next + START_AFTER), None);
        let retry = next + Duration::from_secs(3);
        call.observe(&[CallApp::Slack], retry);
        assert_eq!(call.ready(retry), Some(CallApp::Slack));
    }

    #[test]
    fn rearms_when_the_same_app_rejoins_after_a_short_break() {
        let now = Instant::now();
        let active = [CallApp::Chrome];
        let mut call = CallWindow::default();
        call.observe(&active, now);
        call.handled = true;
        let left = now + START_AFTER;
        assert!(!call.observe(&[], left));
        let joined = left + REJOIN_AFTER;
        assert!(call.observe(&active, joined));
        assert_eq!(call.ready(joined), None);
        let started = joined + START_AFTER;
        call.observe(&active, started);
        assert_eq!(call.ready(started), Some(CallApp::Chrome));
    }
}

#[tauri::command]
pub fn meeting_adapter_setup(app: AppHandle, adapter: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let path = match adapter.as_str() {
            "meet" => {
                crate::meet_host::register().map_err(|e| e.to_string())?;
                let path = app
                    .path()
                    .resource_dir()
                    .map_err(|e| e.to_string())?
                    .join("_up_/extensions/meet");
                if !path.join("manifest.json").is_file() {
                    return Err("Meet extension files missing".into());
                }
                path
            }
            "slack" => PathBuf::from(
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
            ),
            _ => return Err("Unsupported meeting app".into()),
        };
        let status = std::process::Command::new("/usr/bin/open")
            .arg(path)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            return Ok(());
        }
    }
    Err("Could not open meeting setup".into())
}

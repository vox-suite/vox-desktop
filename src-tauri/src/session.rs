use crate::auth::AuthManager;
use crate::bridge_voice as client;
use crate::types::CallStatus;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{State, Manager};
use tokio::sync::oneshot;

const PHASE_IDLE: u8 = 0;
const PHASE_CONNECTING: u8 = 1;
const PHASE_ACTIVE: u8 = 2;

struct ActiveSession {
    stop_tx: oneshot::Sender<()>,
    is_running: Arc<AtomicBool>,
    phase: Arc<AtomicU8>,
    mic_level: Arc<AtomicU32>,
    vox_playing: Arc<AtomicBool>,
}

pub struct SessionManager(Mutex<Option<ActiveSession>>, AtomicU64);

impl SessionManager {
    // Serialize native activation with cancellation and replacement of the call.
    pub(crate) fn activate_current(
        &self,
        running: &Arc<AtomicBool>,
        publish: impl FnOnce(),
    ) -> Result<(), String> {
        let guard = self.0.lock().map_err(|e| e.to_string())?;
        if !guard.as_ref().is_some_and(|call| {
            Arc::ptr_eq(&call.is_running, running)
                && call.phase.load(Ordering::SeqCst) == PHASE_CONNECTING
        }) {
            return Err("Voice session cancelled".into());
        }
        running.store(true, Ordering::SeqCst);
        publish();
        Ok(())
    }

    pub fn new() -> Self {
        Self(Mutex::new(None), AtomicU64::new(0))
    }
}

impl Default for SessionManager {
    fn default() -> Self {
        Self::new()
    }
}

fn status_from_phase(phase: u8, is_running: bool, mic_level: f32, vox_playing: bool) -> CallStatus {
    let state = match phase {
        PHASE_CONNECTING => "connecting",
        PHASE_ACTIVE if is_running => "active",
        PHASE_ACTIVE => "ended",
        _ => "idle",
    };
    let is_speaking = is_running && phase == PHASE_ACTIVE && mic_level > 0.012;
    let is_vox_speaking = is_running && phase == PHASE_ACTIVE && vox_playing;
    CallStatus {
        active: is_running && phase == PHASE_ACTIVE,
        state: state.to_string(),
        mic_level,
        is_speaking,
        is_vox_speaking,
    }
}

#[tauri::command]
pub async fn start_call(
    app: tauri::AppHandle,
    auth: State<'_, AuthManager>,
    state: State<'_, SessionManager>,
) -> Result<CallStatus, String> {
    let audio_lease = app.state::<vox_meeting_recorder::ownership::AudioOwnership>().acquire()?;
    let attempt = state.1.fetch_add(1, Ordering::SeqCst) + 1;
    crate::device_link::emit_local_event(&app, "status", "Voice call connecting...");
    if let Err(err) = auth.refresh_if_expiring().await {
        eprintln!("Vox session refresh failed before call start: {err}");
    }
    let session = auth
        .current_session()
        .ok_or_else(|| "Sign in before starting a call".to_string())?;

    // The refresh above only runs (and can only succeed) when the stored token isn't
    // already past its expiry. If it failed while the token was already expired
    // (e.g. the backend was briefly unreachable), don't attempt a doomed connection
    // that would just surface a confusing raw "401 Unauthorized" — fail clearly instead.
    let already_expired = session
        .expires_at
        .as_deref()
        .and_then(|at| chrono::DateTime::parse_from_rfc3339(at).ok())
        .is_some_and(|at| at.with_timezone(&chrono::Utc) <= chrono::Utc::now());
    if already_expired {
        return Err("Your session expired — please sign in again.".to_string());
    }

    let api_url = auth.state().api_url;

    {
        let mut session_guard = state.0.lock().map_err(|e| e.to_string())?;
        if state.1.load(Ordering::SeqCst) != attempt {
            return Err("Voice session cancelled".into());
        }
        if let Some(existing) = session_guard.take() {
            let _ = existing.stop_tx.send(());
            existing.phase.store(PHASE_IDLE, Ordering::SeqCst);
            existing.is_running.store(false, Ordering::SeqCst);
        }
    }

    let (stop_tx, stop_rx) = oneshot::channel();
    let (ready_tx, ready_rx) = oneshot::channel();
    let is_running = Arc::new(AtomicBool::new(false));
    let phase = Arc::new(AtomicU8::new(PHASE_CONNECTING));
    let mic_level = Arc::new(AtomicU32::new(0));
    let vox_playing = Arc::new(AtomicBool::new(false));
    let vox_playing_clone = Arc::clone(&vox_playing);
    let is_running_clone = Arc::clone(&is_running);
    let phase_clone = Arc::clone(&phase);
    let mic_level_clone = Arc::clone(&mic_level);
    let app_handle = app.clone();

    {
        let mut session_guard = state.0.lock().map_err(|e| e.to_string())?;
        if state.1.load(Ordering::SeqCst) != attempt {
            return Err("Voice session cancelled".into());
        }
        *session_guard = Some(ActiveSession {
            stop_tx,
            is_running,
            phase: Arc::clone(&phase),
            mic_level: Arc::clone(&mic_level),
            vox_playing: Arc::clone(&vox_playing),
        });
    }

    tokio::spawn(async move {
        let _audio_lease = audio_lease;
        let result = client::run_session_loop(
            app_handle,
            api_url,
            session,
            is_running_clone.clone(),
            ready_tx,
            stop_rx,
            mic_level_clone,
            vox_playing_clone,
        )
        .await;
        is_running_clone.store(false, Ordering::SeqCst);
        phase_clone.store(PHASE_IDLE, Ordering::SeqCst);
        if let Err(err) = result {
            eprintln!("Voice session ended with error: {err}");
        }
    });

    match ready_rx.await {
        Ok(Ok(())) => {
            if state.1.load(Ordering::SeqCst) != attempt
                || phase.load(Ordering::SeqCst) != PHASE_CONNECTING
            {
                return Err("Voice session cancelled".into());
            }
            phase.store(PHASE_ACTIVE, Ordering::SeqCst);
            crate::device_link::emit_local_event(
                &app,
                "status",
                "Voice call active — mic listening",
            );
            Ok(status_from_phase(PHASE_ACTIVE, true, 0.0, false))
        }
        Ok(Err(err)) => {
            let mut session_guard = state.0.lock().map_err(|e| e.to_string())?;
            if session_guard
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(&current.phase, &phase))
            {
                let _ = session_guard.take();
            }
            phase.store(PHASE_IDLE, Ordering::SeqCst);
            if state.1.load(Ordering::SeqCst) != attempt || err == "Voice session cancelled" {
                return Err(err);
            }
            crate::device_link::emit_local_event(
                &app,
                "error",
                &format!("Call failed to start: {err}"),
            );
            Err(err)
        }
        Err(_) => {
            let mut session_guard = state.0.lock().map_err(|e| e.to_string())?;
            if session_guard
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(&current.phase, &phase))
            {
                let _ = session_guard.take();
            }
            phase.store(PHASE_IDLE, Ordering::SeqCst);
            if state.1.load(Ordering::SeqCst) != attempt {
                return Err("Voice session cancelled".into());
            }
            crate::device_link::emit_local_event(&app, "error", "Call failed to start");
            Err("Call failed to start".to_string())
        }
    }
}

#[tauri::command]
pub fn end_call(
    app: tauri::AppHandle,
    state: State<'_, SessionManager>,
) -> Result<CallStatus, String> {
    let mut session_guard = state.0.lock().map_err(|e| e.to_string())?;
    state.1.fetch_add(1, Ordering::SeqCst);
    if let Some(session) = session_guard.take() {
        session.phase.store(PHASE_IDLE, Ordering::SeqCst);
        session.is_running.store(false, Ordering::SeqCst);
        let _ = session.stop_tx.send(());
        crate::device_link::emit_local_event(&app, "status", "Voice call ended");
    }
    Ok(status_from_phase(PHASE_IDLE, false, 0.0, false))
}

#[tauri::command]
pub fn call_status(state: State<'_, SessionManager>) -> Result<CallStatus, String> {
    let session_guard = state.0.lock().map_err(|e| e.to_string())?;
    match session_guard.as_ref() {
        Some(session) => {
            let phase = session.phase.load(Ordering::SeqCst);
            let running = session.is_running.load(Ordering::SeqCst);
            let mic_raw = session.mic_level.load(Ordering::Relaxed);
            let mic_level = f32::from_bits(mic_raw);
            let vox_playing = session.vox_playing.load(Ordering::Relaxed);
            if phase == PHASE_ACTIVE && !running {
                Ok(status_from_phase(PHASE_IDLE, false, 0.0, false))
            } else {
                Ok(status_from_phase(phase, running, mic_level, vox_playing))
            }
        }
        None => Ok(status_from_phase(PHASE_IDLE, false, 0.0, false)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delayed_setup_cannot_activate_or_unmute_a_replacement() {
        let manager = SessionManager::new();
        let old = Arc::new(AtomicBool::new(false));
        let retry = Arc::new(AtomicBool::new(false));
        let muted = AtomicBool::new(true);
        let activate = |running| manager.activate_current(running, || muted.store(false, Ordering::SeqCst));
        assert!(activate(&old).is_err());
        *manager.0.lock().unwrap() = Some(ActiveSession {
            stop_tx: oneshot::channel().0,
            is_running: retry.clone(),
            phase: Arc::new(AtomicU8::new(PHASE_CONNECTING)),
            mic_level: Arc::default(),
            vox_playing: Arc::default(),
        });
        activate(&retry).unwrap();
        muted.store(true, Ordering::SeqCst);
        assert!(activate(&old).is_err());
        assert!(muted.load(Ordering::SeqCst));
        assert!(retry.load(Ordering::SeqCst));
        assert!(!old.load(Ordering::SeqCst));
    }
}

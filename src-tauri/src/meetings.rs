//! Meetings workspace reads durable records through Core and shows pending local capture jobs.
use crate::auth::AuthManager;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;
use vox_meeting_store::{now_ms, Meeting, MeetingSummary, Store};

pub(crate) async fn access<T: Send + 'static>(
    app: AppHandle,
    auth: &AuthManager,
    action: impl FnOnce(&mut Store) -> anyhow::Result<T> + Send + 'static,
) -> Result<T, String> {
    access_bound(app, auth, None, action).await
}
pub(crate) async fn access_for_owner<T: Send + 'static>(
    app: AppHandle,
    auth: &AuthManager,
    owner: String,
    action: impl FnOnce(&mut Store) -> anyhow::Result<T> + Send + 'static,
) -> Result<T, String> {
    access_bound(app, auth, Some(owner), action).await
}
async fn access_bound<T: Send + 'static>(
    app: AppHandle,
    auth: &AuthManager,
    expected: Option<String>,
    action: impl FnOnce(&mut Store) -> anyhow::Result<T> + Send + 'static,
) -> Result<T, String> {
    let owner = auth
        .current_session()
        .ok_or("Sign in to access local meeting notes")?
        .user_id;
    if expected.as_ref().is_some_and(|expected| expected != &owner) {
        return Err("Account changed; reopen the meeting".into());
    }
    let account = Uuid::parse_str(&owner).map_err(|_| "Invalid account identity")?;
    let root = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("meeting-capture");
    let value = tauri::async_runtime::spawn_blocking(move || {
        let mut store = Store::open(&root, account)?;
        action(&mut store)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    if auth.current_session().as_ref().map(|s| s.user_id.as_str()) != Some(owner.as_str()) {
        return Err("Account changed; reopen the meeting library".into());
    }
    Ok(value)
}

pub(crate) async fn request(
    auth: &AuthManager,
    owner: &str,
    method: reqwest::Method,
    suffix: &str,
    query: &[(String, String)],
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let token = auth.connector_access_token_for(Some(owner)).await?;
    let output = crate::sync_client::connector_request_with_token(
        auth,
        &token,
        method,
        &format!("/v1/connector-accounts/meetings{suffix}"),
        query,
        body,
        std::time::Duration::from_secs(40),
    )
    .await?;
    if !auth
        .current_session()
        .is_some_and(|session| session.user_id == owner)
    {
        return Err("Account changed; reopen the meeting".into());
    }
    Ok(output)
}

async fn get_meeting(
    app: AppHandle,
    auth: &AuthManager,
    owner: String,
    id: Uuid,
) -> Result<Meeting, String> {
    if let Ok(pending) = access_for_owner(app, auth, owner.clone(), move |store| {
        store.with_preview(id)
    })
    .await
    {
        return Ok(pending);
    }
    let value = request(
        auth,
        &owner,
        reqwest::Method::GET,
        &format!("/records/{id}"),
        &[],
        None,
    )
    .await?;
    serde_json::from_value(value).map_err(|_| "Invalid meeting record".into())
}

#[derive(serde::Serialize)]
pub struct PendingMeeting {
    #[serde(flatten)]
    summary: MeetingSummary,
    processing: Option<&'static str>,
    cloud_transcription: bool,
    transcription_retry_ms: Option<i64>,
}

#[tauri::command]
pub async fn meeting_pending(
    app: AppHandle,
    auth: State<'_, AuthManager>,
) -> Result<Vec<PendingMeeting>, String> {
    let owner = auth.current_session().ok_or("Sign in first")?.user_id;
    let status = app
        .state::<crate::meeting_recording::RecordingState>()
        .statuses_for_owner(&owner);
    access_for_owner(app, &auth, owner, move |store| {
        let now = now_ms()?;
        Ok(store
            .pending_meetings()?
            .into_iter()
            .map(|(m, cloud_transcription, retry_at)| {
                let phase = status
                    .iter()
                    .rev()
                    .find(|status| status.id == Some(m.id))
                    .map(|status| status.phase.as_str());
                let processing = if matches!(phase, Some("recording" | "stopping")) {
                    None
                } else if phase == Some("transcribing") {
                    Some("transcribing")
                } else if cloud_transcription && retry_at > now {
                    Some("retrying_transcription")
                } else if phase == Some("failed") {
                    Some("failed")
                } else if m.audio_available && !m.audio_cleanup_pending {
                    Some(if cloud_transcription {
                        "queued_transcription"
                    } else {
                        "awaiting_transcription"
                    })
                } else if m.analysis.is_none()
                    && matches!(m.auto_summary.as_deref(), Some("pending" | "retrying"))
                {
                    Some("preparing_recap")
                } else {
                    Some("saving")
                };
                PendingMeeting {
                    summary: m.listing(),
                    processing,
                    cloud_transcription,
                    transcription_retry_ms: (processing == Some("retrying_transcription"))
                        .then_some(retry_at),
                }
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn meeting_list(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    offset: u32,
    limit: u32,
    search: Option<String>,
) -> Result<Vec<MeetingSummary>, String> {
    let owner = auth.current_session().ok_or("Sign in first")?.user_id;
    let limit = limit.clamp(1, 100);
    let mut query = vec![
        ("offset".into(), offset.to_string()),
        ("limit".into(), limit.to_string()),
    ];
    if let Some(search) = &search {
        query.push(("search".into(), search.clone()));
    }
    let value = request(
        &auth,
        &owner,
        reqwest::Method::GET,
        "/records",
        &query,
        None,
    )
    .await;
    match value {
        Ok(value) => serde_json::from_value(value).map_err(|_| "Invalid meeting list".into()),
        Err(error) if offset == 0 && search.is_none() => {
            let pending =
                access_for_owner(app, &auth, owner, move |store| store.list(0, limit)).await?;
            if pending.is_empty() {
                return Err(error);
            }
            Ok(pending)
        }
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub async fn meeting_get(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
) -> Result<Meeting, String> {
    let owner = auth.current_session().ok_or("Sign in first")?.user_id;
    get_meeting(app, &auth, owner, id).await
}

#[tauri::command]
pub async fn meeting_recover_interrupted(
    app: AppHandle,
    auth: State<'_, AuthManager>,
) -> Result<Vec<vox_meeting_store::RecoveryReport>, String> {
    access(app, &auth, move |store| {
        store.recover_interrupted(now_ms()?)
    })
    .await
}

#[tauri::command]
pub async fn meeting_export_text(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
) -> Result<bool, String> {
    let session = auth.current_session().ok_or("Sign in first")?;
    let owner = session.user_id;
    let saved = get_meeting(app, &auth, owner.clone(), id).await?;
    let file = rfd::AsyncFileDialog::new()
        .set_title("Export meeting")
        .set_file_name(format!("meeting-{id}.md"))
        .add_filter("Markdown", &["md"])
        .save_file()
        .await;
    let Some(file) = file else { return Ok(false) };
    if auth.current_session().as_ref().map(|s| s.user_id.as_str()) != Some(owner.as_str()) {
        return Err("Account changed; export cancelled".into());
    }
    let text = vox_meeting_store::export_markdown(&saved);
    tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
        use std::io::Write;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut output = options.open(file.path())?;
        output.write_all(text.as_bytes())?;
        output.sync_all()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub async fn meeting_cleanup_audio(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
) -> Result<Meeting, String> {
    let handle = app.clone();
    access(app, &auth, move |s| {
        let pending = s.get(id)?.audio_cleanup_pending;
        let meeting = s.cleanup_audio(id, now_ms()?)?;
        if pending {
            crate::meeting_recording::audio_cleanup_completed(&handle, id);
        }
        Ok(meeting)
    })
    .await
}

#[tauri::command]
pub async fn meeting_rename(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    account_id: String,
    id: Uuid,
    title: String,
) -> Result<(), String> {
    use tauri::Emitter;
    request(
        &auth,
        &account_id,
        reqwest::Method::PATCH,
        &format!("/records/{id}"),
        &[],
        Some(serde_json::json!({ "title": title })),
    )
    .await?;
    let _ = app.emit("meeting-changed", id.to_string());
    Ok(())
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct SpeakerRename {
    source: vox_meeting_store::Source,
    previous: String,
    name: String,
    revision: i64,
}

#[tauri::command]
pub async fn meeting_rename_speaker(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    account_id: String,
    id: Uuid,
    speaker: SpeakerRename,
) -> Result<(), String> {
    use tauri::Emitter;
    request(
        &auth,
        &account_id,
        reqwest::Method::PATCH,
        &format!("/records/{id}"),
        &[],
        Some(serde_json::json!({ "speaker": speaker })),
    )
    .await?;
    let _ = app.emit("meeting-changed", id.to_string());
    Ok(())
}

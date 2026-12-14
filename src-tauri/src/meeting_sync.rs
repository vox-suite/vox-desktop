//! Deliver completed capture jobs to Core's Database module.
use crate::{auth::AuthManager, meeting_recording::root, meetings};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use vox_meeting_store::{agent_summary, agent_transcript, Store};

pub(crate) async fn supervise(app: AppHandle) {
    loop {
        let delay = match publish_one(&app).await {
            Ok(true) => 1,
            Ok(false) => 8,
            Err(_) => 30,
        };
        tokio::time::sleep(Duration::from_secs(delay)).await;
    }
}

async fn publish_one(app: &AppHandle) -> anyhow::Result<bool> {
    let auth = app.state::<AuthManager>();
    let Some(session) = auth.current_session() else {
        return Ok(false);
    };
    let owner = session.user_id;
    let account = owner.parse::<uuid::Uuid>()?;
    let root = root(app).map_err(anyhow::Error::msg)?;
    if !root.join(account.to_string()).join("jobs").is_dir() {
        return Ok(false);
    }
    let reading_root = root.clone();
    let next = tauri::async_runtime::spawn_blocking(move || -> anyhow::Result<_> {
        let mut store = Store::open(&reading_root, account)?;
        store.cleanup_pending_audio(vox_meeting_store::now_ms()?)?;
        store.next_publish()
    })
    .await??;
    let Some(meeting) = next else {
        return Ok(false);
    };
    let id = meeting.id;
    let revision = meeting.revision;
    let recap_ready = meeting
        .analysis
        .as_ref()
        .is_some_and(|analysis| !analysis.stale);
    let summary = agent_summary(&meeting).unwrap_or_default();
    let transcript = agent_transcript(&meeting).unwrap_or_default();
    let result = meetings::request(
        &auth,
        &owner,
        reqwest::Method::POST,
        "/records",
        &[],
        Some(serde_json::json!({
            "meeting": meeting, "summary": summary, "transcript": transcript,
        })),
    )
    .await;
    if result.is_err() {
        tauri::async_runtime::spawn_blocking(move || {
            Store::open(&root, account)?.defer_publish(
                id,
                revision,
                vox_meeting_store::now_ms()? + 30_000,
            )
        })
        .await??;
        return Ok(true);
    }
    tauri::async_runtime::spawn_blocking(move || {
        Store::open(&root, account)?.finish_publish(id, revision)
    })
    .await??;
    if auth
        .current_session()
        .is_some_and(|session| session.user_id == owner)
    {
        let _ = app.emit("meeting-changed", id.to_string());
        if recap_ready {
            let _ = app.emit(
                "meeting-recap-ready",
                serde_json::json!({
                    "accountId": owner,
                    "id": id,
                    "title": meeting.title,
                }),
            );
        }
    }
    Ok(true)
}

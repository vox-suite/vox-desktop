//! Account-bound backup of the generated Markdown projection.
use crate::{auth::AuthManager, meeting_recording::root};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use uuid::Uuid;
use vox_meeting_store::{MeetingBackup, Store};

const BUCKET: &str = "vox-meetings";

pub(crate) async fn supervise(app: AppHandle) {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .redirect(reqwest::redirect::Policy::none())
        .build()
    else {
        return;
    };
    loop {
        let delay = match backup_one(&app, &client).await {
            Ok(true) => 1,
            Ok(false) => 15,
            Err(_) => 45,
        };
        tokio::time::sleep(Duration::from_secs(delay)).await;
    }
}

async fn backup_one(app: &AppHandle, client: &reqwest::Client) -> anyhow::Result<bool> {
    let auth = app.state::<AuthManager>();
    if !auth.config().supabase_auth {
        return Ok(false);
    }
    let Some(session) = auth.current_session() else {
        return Ok(false);
    };
    let owner = Uuid::parse_str(&session.user_id)?;
    let root = root(app).map_err(anyhow::Error::msg)?;
    let reading_root = root.clone();
    let next =
        tauri::async_runtime::spawn_blocking(move || -> anyhow::Result<Option<MeetingBackup>> {
            if !reading_root
                .join(owner.to_string())
                .join("meetings.sqlite3")
                .is_file()
            {
                return Ok(None);
            }
            Store::open(&reading_root, owner)?.next_meeting_backup()
        })
        .await??;
    let Some(next) = next else {
        return Ok(false);
    };
    let token = auth
        .connector_access_token_for(Some(&session.user_id))
        .await
        .map_err(anyhow::Error::msg)?;
    let url = crate::sync_client::connector_endpoint(
        &auth.config().supabase_url,
        &format!("/storage/v1/object/{BUCKET}"),
    )
    .map_err(anyhow::Error::msg)?;
    let key = format!("{owner}/{}.md", next.id);
    let request = match next.markdown {
        Some(markdown) => client
            .post(format!("{url}/{key}"))
            .header("x-upsert", "true")
            .header(reqwest::header::CONTENT_TYPE, "text/markdown")
            .body(markdown),
        None => client
            .delete(url)
            .json(&serde_json::json!({ "prefixes": [key] })),
    };
    request
        .header("apikey", auth.config().supabase_anon_key.as_str())
        .bearer_auth(token)
        .send()
        .await?
        .error_for_status()?;
    tauri::async_runtime::spawn_blocking(move || {
        Store::open(&root, owner)?.finish_meeting_backup(next.id, next.revision)
    })
    .await??;
    Ok(true)
}

//! Cloud text summaries and existing meeting analysis commands.
use crate::{
    auth::AuthManager,
    meetings::{access, access_for_owner},
};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use vox_meeting_store::{now_ms, Meeting};
use vox_shared::meetings::{request_hash, AnalysisRequest, AnalysisResponse};
async fn post(
    auth: &AuthManager,
    token: &str,
    path: &str,
    body: &serde_json::Value,
) -> Result<(u16, serde_json::Value), String> {
    use futures_util::StreamExt;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(90))
        .build()
        .map_err(|_| "Vox connection unavailable")?;
    let response = client
        .post(format!(
            "{}{}",
            auth.state().api_url.trim_end_matches('/'),
            path
        ))
        .bearer_auth(token)
        .json(body)
        .send()
        .await
        .map_err(|_| {
            "Could not reach Vox. Saved meeting data is unchanged; retry when connected."
        })?;
    let status = response.status().as_u16();
    if response.content_length().is_some_and(|n| n > 512_000) {
        return Err("Vox returned an oversized response".into());
    }
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "Vox response was interrupted; retry")?;
        if bytes.len() + chunk.len() > 512_000 {
            return Err("Vox returned an oversized response".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let value = serde_json::from_slice(&bytes).map_err(|_| "Vox returned an invalid response")?;
    Ok((status, value))
}
fn error(status: u16, value: &serde_json::Value) -> String {
    if status == 404 {
        return "This server version does not support meeting processing yet".into();
    }
    value
        .get("error")
        .and_then(|v| v.as_str())
        .filter(|s| s.len() <= 1000)
        .unwrap_or("Vox could not complete this request. Saved meeting data is unchanged.")
        .into()
}
#[tauri::command]
pub async fn meeting_analyze(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
    my_names: Vec<String>,
    timezone: String,
    force: bool,
) -> Result<Meeting, String> {
    auth.refresh_if_expiring().await?;
    let session = auth
        .current_session()
        .ok_or("Sign in before generating a summary")?;
    let owner = session.user_id.clone();
    let (input, cached) = access_for_owner(app.clone(), &auth, owner.clone(), move |store| {
        let input = store.analysis_request(id, my_names, timezone)?;
        let meeting = store.get(id)?;
        let cached = !force
            && meeting
                .analysis
                .as_ref()
                .is_some_and(|a| !a.stale && a.input_hash == request_hash(&input));
        Ok((input, if cached { Some(meeting) } else { None }))
    })
    .await?;
    if let Some(meeting) = cached {
        return Ok(meeting);
    }
    request_summary(app, &auth, owner, id, input).await
}

async fn request_summary(
    app: AppHandle,
    auth: &AuthManager,
    owner: String,
    id: Uuid,
    input: AnalysisRequest,
) -> Result<Meeting, String> {
    let token = auth.connector_access_token_for(Some(&owner)).await?;
    require_owner(&auth, &owner)?;
    let value = crate::sync_client::connector_request_with_token(
        &auth,
        &token,
        reqwest::Method::POST,
        "/v1/connector-accounts/meetings/analyze",
        &[],
        Some(serde_json::to_value(&input).map_err(|e| e.to_string())?),
        std::time::Duration::from_secs(75),
    )
    .await?;
    let response: AnalysisResponse =
        serde_json::from_value(value).map_err(|_| "Vox returned an invalid meeting analysis")?;
    access_for_owner(app, &auth, owner, move |store| {
        store.save_analysis(id, &input, response, now_ms()?)
    })
    .await
}
/// Run independently of the Meetings webview. The local queue survives quit and sign-out.
pub(crate) async fn supervise(app: AppHandle) {
    use std::time::Duration;
    loop {
        let delay = if summarize_next(&app).await.unwrap_or(false) {
            1
        } else {
            12
        };
        tokio::time::sleep(Duration::from_secs(delay)).await;
    }
}

async fn summarize_next(app: &AppHandle) -> Result<bool, String> {
    let auth = app.state::<AuthManager>();
    let Some(session) = auth.current_session() else {
        return Ok(false);
    };
    let owner = session.user_id;
    let account = Uuid::parse_str(&owner).map_err(|_| "Invalid account identity")?;
    let db = crate::meeting_recording::root(app)?
        .join(account.to_string())
        .join("meetings.sqlite3");
    if !db.is_file() {
        return Ok(false);
    }
    let names = subject_aliases(session.user_name.as_deref());
    let timezone = iana_time_zone::get_timezone().unwrap_or_else(|_| "UTC".into());
    let pending = access_for_owner(app.clone(), &auth, owner.clone(), move |store| {
        let now = now_ms()?;
        let Some(id) = store.next_auto_summary(now)? else {
            return Ok(None);
        };
        Ok(Some((id, store.analysis_request(id, names, timezone).ok())))
    })
    .await?;
    let Some((id, input)) = pending else {
        return Ok(false);
    };
    let retry_at = match input {
        Some(input) => match request_summary(app.clone(), &auth, owner.clone(), id, input).await {
            Ok(_) => None,
            // Allow other calls to finish while a transient error backs off.
            Err(_) => Some(now_ms().map_err(|error| error.to_string())? + 120_000),
        },
        None => Some(i64::MAX),
    };
    if let Some(retry_at) = retry_at {
        access_for_owner(app.clone(), &auth, owner.clone(), move |store| {
            store.defer_auto_summary(id, retry_at)
        })
        .await?;
    }
    if require_owner(&auth, &owner).is_ok() {
        let _ = app.emit("meeting-summary-changed", id.to_string());
    }
    Ok(true)
}

fn subject_aliases(name: Option<&str>) -> Vec<String> {
    let Some(name) = name.map(str::trim).filter(|name| !name.is_empty()) else {
        return vec![];
    };
    [
        Some(name),
        name.split_whitespace()
            .next()
            .filter(|first| *first != name),
    ]
    .into_iter()
    .flatten()
    .filter(|alias| {
        alias.chars().count() >= 2 && alias.len() <= 100 && !alias.chars().any(char::is_control)
    })
    .map(str::to_owned)
    .collect()
}

#[tauri::command]
pub async fn meeting_promote_action(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
    key: String,
) -> Result<Meeting, String> {
    auth.refresh_if_expiring().await?;
    let session = auth
        .current_session()
        .ok_or("Sign in before adding a task")?;
    let owner = session.user_id.clone();
    let task_key = key.clone();
    let body = access_for_owner(app.clone(), &auth, owner.clone(), move |store| {
        store.prepare_action(id, &task_key)
    })
    .await?;
    let Some(body) = body else {
        return access_for_owner(app, &auth, owner, move |store| store.get(id)).await;
    };
    let (status, value) = post(&auth, &session.vox_token, "/v1/personal-tasks", &body).await?;
    let span = if status == 410 {
        None
    } else {
        if status != 200 && status != 201 {
            return Err(error(status, &value));
        }
        Some(
            value
                .pointer("/task/id")
                .and_then(|v| v.as_str())
                .and_then(|id| Uuid::parse_str(id).ok())
                .ok_or("Task response was invalid; retry the saved approval")?,
        )
    };
    access_for_owner(app, &auth, owner, move |store| {
        store.finish_action(id, &key, span)
    })
    .await
}
#[tauri::command]
pub async fn meeting_dismiss_action(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
    key: String,
) -> Result<Meeting, String> {
    access(app, &auth, move |store| store.dismiss_action(id, &key)).await
}

fn require_owner(auth: &AuthManager, owner: &str) -> Result<(), String> {
    if auth.current_session().as_ref().map(|s| s.user_id.as_str()) != Some(owner) {
        return Err("Account changed; reopen the meeting".into());
    }
    Ok(())
}

#[derive(Clone, Copy, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MeetingView {
    Summary,
    Transcript,
}

#[tauri::command]
pub async fn meeting_ask(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    id: Uuid,
    view: MeetingView,
    question: String,
) -> Result<String, String> {
    use crate::sync_client::connector_request_with_token;
    use std::time::Duration;
    if question.trim().is_empty() || question.len() > 4096 {
        return Err("Enter a question of up to 4,096 bytes".into());
    }
    let owner = auth.current_session().ok_or("Sign in first")?.user_id;
    let token = auth.connector_access_token_for(Some(&owner)).await?;
    require_owner(&auth, &owner)?;
    let grants = connector_request_with_token(
        &auth,
        &token,
        reqwest::Method::GET,
        "/v1/connector-accounts/meetings/access",
        &[],
        None,
        Duration::from_secs(12),
    )
    .await?;
    let scope = match view {
        MeetingView::Summary => "summary",
        MeetingView::Transcript => "transcript",
    };
    if grants[scope].as_bool() != Some(true) {
        return Err(format!(
            "Enable {scope} access in Connections → Meetings first."
        ));
    }
    let context = access_for_owner(app, &auth, owner.clone(), move |store| {
        let meeting = store.get(id)?;
        match view {
            MeetingView::Summary => vox_meeting_store::agent_summary(&meeting),
            MeetingView::Transcript => vox_meeting_store::agent_transcript(&meeting),
        }
    })
    .await?;
    require_owner(&auth, &owner)?;
    let result = connector_request_with_token(
        &auth,
        &token,
        reqwest::Method::POST,
        "/v1/connector-accounts/meetings/ask",
        &[],
        Some(serde_json::json!({"view":view,"question":question,"context":context})),
        Duration::from_secs(75),
    )
    .await?;
    require_owner(&auth, &owner)?;
    result["reply"]
        .as_str()
        .map(str::to_owned)
        .ok_or("Invalid agent answer".into())
}

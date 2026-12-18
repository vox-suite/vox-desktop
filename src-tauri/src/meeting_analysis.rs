//! Cloud text summaries and existing meeting analysis commands.
use crate::{auth::AuthManager, meetings::access_for_owner};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use vox_meeting_store::{now_ms, Meeting};
use vox_shared::meetings::{AnalysisRequest, AnalysisResponse};
async fn request_summary(
    app: AppHandle,
    auth: &AuthManager,
    owner: String,
    id: Uuid,
    input: AnalysisRequest,
) -> Result<Meeting, String> {
    let token = auth.connector_access_token_for(Some(&owner)).await?;
    require_owner(&auth, &owner)?;
    let names = access_for_owner(app.clone(), auth, owner.clone(), move |s| {
        s.display_names(id)
    })
    .await?;
    let body = if names.is_empty() {
        serde_json::to_value(&input).map_err(|e| e.to_string())?
    } else {
        serde_json::json!({"request":&input,"display_names":names})
    };
    let mut value = crate::sync_client::connector_request_with_token(
        &auth,
        &token,
        reqwest::Method::POST,
        "/v1/connector-accounts/meetings/analyze",
        &[
            ("include_title".into(), "true".into()),
            ("detailed".into(), "true".into()),
            ("include_debrief".into(), "true".into()),
        ],
        Some(body),
        std::time::Duration::from_secs(135),
    )
    .await?;
    let suggested_title = value
        .as_object_mut()
        .and_then(|object| object.remove("suggested_title"))
        .and_then(|title| title.as_str().map(str::to_owned));
    let debrief = value
        .as_object_mut()
        .and_then(|object| object.remove("debrief"));
    let response: AnalysisResponse =
        serde_json::from_value(value).map_err(|_| "Vox returned an invalid meeting analysis")?;
    access_for_owner(app, &auth, owner, move |store| {
        store.save_analysis(
            id,
            &input,
            response,
            suggested_title.as_deref(),
            debrief,
            now_ms()?,
        )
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
        .join("jobs");
    if !db.is_dir() {
        return Ok(false);
    }
    let names = subject_aliases(session.user_name.as_deref());
    let timezone = iana_time_zone::get_timezone().unwrap_or_else(|_| "UTC".into());
    let pending = access_for_owner(app.clone(), &auth, owner.clone(), move |store| {
        let now = now_ms()?;
        let Some(id) = store.next_auto_summary(now)? else {
            return Ok(None);
        };
        Ok(Some((id, store.analysis_request(id, names, timezone))))
    })
    .await?;
    let Some((id, input)) = pending else {
        return Ok(false);
    };
    let retry_at = match input {
        Ok(input) => match request_summary(app.clone(), &auth, owner.clone(), id, input).await {
            Ok(_) => None,
            // Allow other calls to finish while a transient error backs off.
            Err(error) => {
                eprintln!("Meeting recap request failed for {id}: {error}");
                Some(now_ms().map_err(|error| error.to_string())? + 120_000)
            }
        },
        Err(error) => {
            eprintln!("Meeting recap input was rejected for {id}: {error}");
            Some(i64::MAX)
        }
    };
    if let Some(retry_at) = retry_at {
        access_for_owner(app.clone(), &auth, owner.clone(), move |store| {
            store.defer_auto_summary(id, retry_at)
        })
        .await?;
    }
    if require_owner(&auth, &owner).is_ok() {
        let _ = app.emit("meeting-changed", id.to_string());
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
    let result = connector_request_with_token(
        &auth,
        &token,
        reqwest::Method::POST,
        "/v1/connector-accounts/meetings/ask",
        &[],
        Some(serde_json::json!({"view":view,"question":question,"meeting_id":id})),
        Duration::from_secs(75),
    )
    .await?;
    require_owner(&auth, &owner)?;
    result["reply"]
        .as_str()
        .map(str::to_owned)
        .ok_or("Invalid agent answer".into())
}

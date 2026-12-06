/**
* Persistent read-only WebSocket to Vox Core that signals when the user's
* data (e.g. tasks) changed elsewhere — a phone call, another device — so
* the desktop UI can refetch immediately instead of waiting on its poll
* interval. Always on while signed in; unlike the device-control socket in
* `device_link`, this carries no commands and needs no remote-control
* consent.
*/
use crate::{auth::AuthManager, sync_client::connector_endpoint};
use futures_util::StreamExt;
use serde_json::json;
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

const RETRY_DELAY: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct CanvasConnection(Mutex<Option<String>>);

#[tauri::command]
pub fn canvas_activity_connected(
    auth: State<'_, AuthManager>,
    state: State<'_, CanvasConnection>,
) -> bool {
    let connected = state.0.lock().unwrap_or_else(|error| error.into_inner());
    auth.current_session()
        .is_some_and(|session| connected.as_deref() == Some(&session.user_id))
}

fn canvas_status(app: &AppHandle, account: Option<&str>) {
    let state = app.state::<CanvasConnection>();
    *state.0.lock().unwrap_or_else(|error| error.into_inner()) = account.map(str::to_owned);
    let _ = app.emit(
        "vox-live-update",
        json!({"type":"canvas_stream", "connected":account.is_some()}).to_string(),
    );
}

fn socket_url(api_url: &str) -> String {
    let clean = api_url.trim_end_matches('/');
    let base = if let Some(rest) = clean.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = clean.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        format!("ws://{clean}")
    };
    format!("{base}/v1/me/events/socket")
}

async fn connect_and_listen(
    app: &AppHandle,
    url: &str,
    token: &str,
    canvas_user: Option<&str>,
) -> Result<(), String> {
    let mut request = url
        .into_client_request()
        .map_err(|e| format!("invalid live socket url: {e}"))?;
    let mut header_value = HeaderValue::from_str(&format!("Bearer {token}"))
        .map_err(|e| format!("invalid auth header: {e}"))?;
    header_value.set_sensitive(true);
    request.headers_mut().insert("authorization", header_value);

    let (mut socket, _) = tokio::time::timeout(Duration::from_secs(10), connect_async(request))
        .await
        .map_err(|_| "Live socket connection timed out".to_owned())?
        .map_err(|e| format!("live socket connect failed: {e}"))?;
    if let Some(user) = canvas_user {
        let auth = app.state::<AuthManager>();
        let signed_in = || {
            auth.current_session()
                .is_some_and(|session| session.user_id == user)
        };
        if !signed_in() {
            return Ok(());
        }
        canvas_status(app, Some(user));
        let mut session_check = tokio::time::interval(Duration::from_secs(1));
        let idle = tokio::time::sleep(Duration::from_secs(50));
        tokio::pin!(idle);
        loop {
            tokio::select! {
                _ = &mut idle => break,
                _ = session_check.tick() => { if !signed_in() { break; } }
                received = socket.next() => {
                    let Some(Ok(message)) = received else { break; };
                    if message.is_close() || !signed_in() { break; }
                    idle.as_mut().reset(tokio::time::Instant::now() + Duration::from_secs(50));
                    if let Message::Text(text) = message {
                        let _ = app.emit("vox-live-update", text.to_string());
                    }
                }
            }
        }
        canvas_status(app, None);
    } else {
        while let Some(Ok(message)) = socket.next().await {
            if let Message::Text(text) = message {
                let _ = app.emit("vox-live-update", text.to_string());
            }
        }
    }
    Ok(())
}

/// Runs forever: while signed in, keeps a live socket to Core open so a task
/// created or updated anywhere (a call, another device, the app itself)
/// pushes into this UI instead of waiting on the next poll. Reconnects on
/// any drop.
// ponytail: fixed retry delay, no exponential backoff — same tradeoff as
// device_link's supervisor, add if reconnect storms ever matter.
pub async fn run_supervisor(app: AppHandle) {
    loop {
        let auth = app.state::<AuthManager>();
        let canvas = auth.config().supabase_auth;
        if !canvas {
            if let Err(err) = auth.refresh_if_expiring().await {
                eprintln!("Vox session refresh failed: {err}");
            }
        }
        let Some(session) = auth.current_session() else {
            tokio::time::sleep(RETRY_DELAY).await;
            continue;
        };
        let result = if canvas {
            async {
                let mut url =
                    connector_endpoint(&auth.config().connector_api_url, "/v1/canvas/activity")?;
                url.set_scheme(if url.scheme() == "https" { "wss" } else { "ws" })
                    .map_err(|_| "Invalid canvas socket URL")?;
                let token = auth.connector_access_token().await?;
                if auth
                    .current_session()
                    .is_some_and(|current| current.user_id == session.user_id)
                {
                    connect_and_listen(&app, url.as_str(), &token, Some(&session.user_id)).await
                } else {
                    Ok(())
                }
            }
            .await
        } else {
            connect_and_listen(
                &app,
                &socket_url(&auth.config().api_url),
                &session.vox_token,
                None,
            )
            .await
        };
        if let Err(err) = result {
            eprintln!("Vox live socket disconnected: {err}");
        }
        tokio::time::sleep(RETRY_DELAY).await;
    }
}

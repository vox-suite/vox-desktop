//! Read-only Core events. The native client owns the bearer token and
//! forwards JSON to the WebView. This link never accepts device commands.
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

async fn listen_canvas(
    app: &AppHandle,
    user: &str,
    mut events: impl futures_util::Stream<Item = Option<String>> + Unpin,
) {
    let auth = app.state::<AuthManager>();
    let signed_in = || {
        auth.current_session()
            .is_some_and(|session| session.user_id == user)
    };
    if !signed_in() {
        return;
    }
    canvas_status(app, Some(user));
    let mut session_check = tokio::time::interval(Duration::from_secs(1));
    let idle = tokio::time::sleep(Duration::from_secs(50));
    tokio::pin!(idle);
    loop {
        tokio::select! {
            _ = &mut idle => break,
            _ = session_check.tick() => { if !signed_in() { break; } }
            message = events.next() => {
                let Some(Some(text)) = message else { break; };
                if !signed_in() { break; }
                idle.as_mut().reset(tokio::time::Instant::now() + Duration::from_secs(50));
                if !text.is_empty() {
                    let _ = app.emit("vox-live-update", text);
                }
            }
        }
    }
    canvas_status(app, None);
}

// Keep the endpoint and session alive until the ordered server stream ends.
async fn try_webtransport(app: &AppHandle, mut url: url::Url, token: &str, user: &str) -> bool {
    use tokio_util::codec::{FramedRead, LinesCodec};
    use wtransport::{endpoint::ConnectOptions, ClientConfig, Endpoint};
    if url.scheme() != "https" {
        return false;
    }
    // The HTTPS reverse proxy owns UDP 443. Core serves QUIC directly.
    let port = std::env::var("VOX_ACTIVITY_UDP_PORT").ok();
    let port = port
        .as_deref()
        .or(option_env!("VOX_ACTIVITY_UDP_PORT"))
        .unwrap_or_else(|| {
            if url.host_str() == Some("api.callvox.in") {
                "4433"
            } else {
                "0"
            }
        });
    let Ok(port) = port.parse::<u16>() else {
        return false;
    };
    if port == 0 || url.set_port(Some(port)).is_err() {
        return false;
    }
    let connect = async {
        let config = ClientConfig::builder()
            .with_bind_default()
            .with_native_certs()
            .build();
        let endpoint = Endpoint::client(config).ok()?;
        let options = ConnectOptions::builder(url)
            .add_header("authorization", format!("Bearer {token}"))
            .build();
        let connection = endpoint.connect(options).await.ok()?;
        let incoming = connection.accept_uni().await.ok()?;
        let mut lines = FramedRead::new(incoming, LinesCodec::new_with_max_length(65536));
        if !lines.next().await?.ok()?.is_empty() {
            return None;
        }
        Some((endpoint, connection, lines))
    };
    let Ok(Some((_endpoint, _connection, lines))) =
        tokio::time::timeout(Duration::from_secs(3), connect).await
    else {
        return false;
    };
    listen_canvas(app, user, lines.map(Result::ok)).await;
    true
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
        listen_canvas(
            app,
            user,
            socket.map(|item| match item {
                Ok(Message::Text(text)) => Some(text.to_string()),
                Ok(Message::Close(_)) | Err(_) => None,
                _ => Some(String::new()),
            }),
        )
        .await;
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
                let token = auth.connector_access_token().await?;
                let signed_in = || {
                    auth.current_session()
                        .is_some_and(|current| current.user_id == session.user_id)
                };
                if !signed_in() {
                    return Ok(());
                }
                let served = try_webtransport(&app, url.clone(), &token, &session.user_id).await;
                if served || !signed_in() {
                    return Ok(());
                }
                url.set_scheme(if url.scheme() == "https" { "wss" } else { "ws" })
                    .map_err(|_| "Invalid canvas socket URL")?;
                connect_and_listen(&app, url.as_str(), &token, Some(&session.user_id)).await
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

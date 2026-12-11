use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::config::PublicConfig;
use crate::pkce::{code_challenge, generate_code_verifier, oauth_params};
use crate::session_store::{
    clear_pending_oauth, clear_session, load_pending_oauth, load_session, save_pending_oauth,
    save_session, PersistedOauth, StoredSession,
};

const OAUTH_SCHEME: &str = "vox";
const OAUTH_PENDING_TTL_SECS: i64 = 600;
/// Loopback used in dev builds (macOS) and ALL Windows builds.
/// On Windows the vox:// scheme only works after the app is installed via the
/// NSIS installer AND the OS has registered it — running the raw .exe gets
/// no deep-link callback at all. Use the loopback for reliability.
#[cfg(any(debug_assertions, windows))]
const DEV_OAUTH_LOOPBACK: &str = "http://127.0.0.1:17843/auth/callback";
#[cfg(any(debug_assertions, windows))]
const DEV_OAUTH_PORT: u16 = 17843;

/// Shared HTTP client with a 15-second connect+response timeout so a
/// slow/unreachable API server doesn't block sign-in indefinitely.
fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .unwrap_or_default()
}

#[derive(Clone, Debug, Serialize)]
pub struct AuthState {
    pub signed_in: bool,
    pub user_id: Option<String>,
    pub email: Option<String>,
    pub bridge_url: String,
    pub api_url: String,
    pub has_phone: bool,
    pub requires_phone: bool,
    pub phone_verified: bool,
    pub user_name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Deserialize)]
struct SupabaseTokenResponse {
    access_token: String,
    refresh_token: String,
    expires_in: Option<i64>,
    user: Option<SupabaseUser>,
}

fn refresh_requires_sign_in(code: &str) -> bool {
    matches!(
        code,
        "refresh_token_not_found"
            | "refresh_token_already_used"
            | "session_expired"
            | "session_not_found"
            | "invalid_grant"
    )
}

#[cfg(test)]
mod refresh_tests {
    use super::refresh_requires_sign_in;

    #[test]
    fn only_terminal_refresh_errors_require_a_new_sign_in() {
        assert!(refresh_requires_sign_in("refresh_token_not_found"));
        assert!(refresh_requires_sign_in("refresh_token_already_used"));
        assert!(refresh_requires_sign_in("session_expired"));
        assert!(!refresh_requires_sign_in("over_request_rate_limit"));
        assert!(!refresh_requires_sign_in("request_timeout"));
        assert!(!refresh_requires_sign_in(""));
    }
}

#[derive(Deserialize)]
struct SupabaseUser {
    id: String,
    email: Option<String>,
    #[serde(default)]
    is_anonymous: bool,
    #[serde(default)]
    user_metadata: Option<serde_json::Value>,
}

fn parse_user_metadata_val(meta: Option<&serde_json::Value>) -> (Option<String>, Option<String>) {
    let Some(meta) = meta else {
        return (None, None);
    };
    let user_name = meta
        .get("full_name")
        .or_else(|| meta.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let avatar_url = meta
        .get("avatar_url")
        .or_else(|| meta.get("picture"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    (user_name, avatar_url)
}

fn extract_metadata_from_jwt(token: &str) -> (Option<String>, Option<String>) {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() < 2 {
        return (None, None);
    }
    let payload_b64 = parts[1];
    let padded = match payload_b64.len() % 4 {
        2 => format!("{}==", payload_b64),
        3 => format!("{}=", payload_b64),
        _ => payload_b64.to_string(),
    };

    use base64::engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD};
    use base64::Engine;

    let decoded = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .or_else(|_| URL_SAFE.decode(&padded))
        .or_else(|_| STANDARD.decode(&padded));

    if let Ok(bytes) = decoded {
        if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&bytes) {
            let (mut name, mut avatar) = parse_user_metadata_val(val.get("user_metadata"));
            if name.is_none() {
                name = val
                    .get("full_name")
                    .or_else(|| val.get("name"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
            }
            if avatar.is_none() {
                avatar = val
                    .get("avatar_url")
                    .or_else(|| val.get("picture"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
            }
            if name.is_none() || avatar.is_none() {
                if let Some(identities) = val.get("identities").and_then(|i| i.as_array()) {
                    for id in identities {
                        if let Some(id_data) = id.get("identity_data") {
                            let (id_name, id_avatar) = parse_user_metadata_val(Some(id_data));
                            if name.is_none() {
                                name = id_name;
                            }
                            if avatar.is_none() {
                                avatar = id_avatar;
                            }
                        }
                    }
                }
            }
            return (name, avatar);
        }
    }
    (None, None)
}

#[derive(Deserialize)]
struct AuthExchangeResponse {
    token: String,
    user_id: Uuid,
    expires_at: String,
    has_phone: bool,
    #[serde(default)]
    phone_verified: bool,
}

#[derive(Deserialize)]
struct CoreMeResponse {
    user_id: Uuid,
    has_phone: bool,
    #[serde(default)]
    phone_verified: bool,
}

struct PendingOauth {
    tx: oneshot::Sender<Result<AuthState, String>>,
}

pub struct AuthManager {
    config: PublicConfig,
    session: Mutex<Option<StoredSession>>,
    reauth_required: AtomicBool,
    oauth_in_progress: AtomicBool,
    pending_oauth: Mutex<Option<PendingOauth>>,
    /// Serializes callback handling so duplicate macOS Opened/on_open_url events
    /// cannot clear pending mid-flight and race the waiting Google sign-in.
    oauth_finish: tokio::sync::Mutex<()>,
    session_refresh: tokio::sync::Mutex<()>,
    app: Mutex<Option<tauri::AppHandle>>,
}

impl AuthManager {
    pub fn new() -> Result<Self, String> {
        let config = PublicConfig::load()?;
        let session = match load_session() {
            Ok(s) => s.filter(|session| config.supabase_auth || !session.vox_token.is_empty()),
            Err(err) => {
                eprintln!("Warning: failed to load session on startup: {err}");
                None
            }
        };
        Ok(Self {
            config,
            session: Mutex::new(session),
            reauth_required: AtomicBool::new(false),
            oauth_in_progress: AtomicBool::new(false),
            pending_oauth: Mutex::new(None),
            oauth_finish: tokio::sync::Mutex::new(()),
            session_refresh: tokio::sync::Mutex::new(()),
            app: Mutex::new(None),
        })
    }

    pub fn state(&self) -> AuthState {
        let session = self.current_session();
        let (user_name, avatar_url) = session
            .as_ref()
            .map(|s| {
                let mut name = s.user_name.clone();
                let mut avatar = s.avatar_url.clone();
                if name.is_none() || avatar.is_none() {
                    let (jwt_name, jwt_avatar) = extract_metadata_from_jwt(&s.access_token);
                    if name.is_none() {
                        name = jwt_name;
                    }
                    if avatar.is_none() {
                        avatar = jwt_avatar;
                    }
                }
                (name, avatar)
            })
            .unwrap_or((None, None));

        AuthState {
            signed_in: session.is_some(),
            user_id: session.as_ref().map(|s| s.user_id.clone()),
            email: session.as_ref().and_then(|s| s.email.clone()),
            bridge_url: self.config.bridge_url.clone(),
            api_url: self.config.api_url.clone(),
            has_phone: session.as_ref().map(|s| s.has_phone).unwrap_or(false),
            requires_phone: !self.config.supabase_auth,
            phone_verified: session.as_ref().map(|s| s.phone_verified).unwrap_or(false),
            user_name,
            avatar_url,
        }
    }

    pub fn config(&self) -> &PublicConfig {
        &self.config
    }

    pub fn current_session(&self) -> Option<StoredSession> {
        self.pull_session_from_store();
        self.session.lock().ok().and_then(|guard| {
            if self.reauth_required.load(Ordering::Relaxed) {
                None
            } else {
                guard.clone()
            }
        })
    }

    fn pull_session_from_store(&self) {
        let Ok(mut guard) = self.session.lock() else {
            return;
        };
        if guard.is_some() {
            return;
        }
        match load_session() {
            Ok(Some(session)) if self.config.supabase_auth || !session.vox_token.is_empty() => {
                *guard = Some(session);
            }
            Ok(_) => {}
            Err(err) => {
                eprintln!("Warning: pull_session_from_store failed: {err}");
            }
        }
    }

    /// Completes Google OAuth from a deep link in whatever process macOS opened.
    pub async fn finish_oauth_from_url(&self, callback: &url::Url) -> Result<AuthState, String> {
        let _guard = self.oauth_finish.lock().await;
        let result = self.finish_oauth_inner(callback).await;
        // Always wake the waiting sign_in_with_google command, whether success or failure.
        match &result {
            Ok(state) => {
                if let Ok(mut pending) = self.pending_oauth.lock() {
                    if let Some(p) = pending.take() {
                        let _ = p.tx.send(Ok(state.clone()));
                    }
                }
            }
            Err(err) => {
                // Duplicate callbacks after a successful finish should not poison the waiter.
                self.pull_session_from_store();
                if self.current_session().is_some() {
                    if let Ok(mut pending) = self.pending_oauth.lock() {
                        if let Some(p) = pending.take() {
                            let _ = p.tx.send(Ok(self.state()));
                        }
                    }
                } else {
                    self.fail_pending(err.clone());
                }
            }
        }
        result
    }

    async fn finish_oauth_inner(&self, callback: &url::Url) -> Result<AuthState, String> {
        if !is_allowed_oauth_callback(callback) {
            return Err(format!(
                "Unexpected OAuth callback scheme ({})",
                callback.scheme()
            ));
        }

        let params = oauth_params(callback);
        if let Some(error) = params.get("error") {
            let description = params
                .get("error_description")
                .cloned()
                .unwrap_or_default()
                .replace('+', " ");
            let message = format!("Google sign-in failed: {error} {description}");
            let _ = clear_pending_oauth();
            return Err(message.trim().to_string());
        }

        let persisted = match load_pending_oauth()? {
            Some(pending) => pending,
            None => {
                // Another delivery path (or another Vox process) may have already finished.
                self.pull_session_from_store();
                if self.current_session().is_some() {
                    return Ok(self.state());
                }
                return Err(
                    "No sign-in is in progress. Click Continue with Google again in this app."
                        .to_string(),
                );
            }
        };
        if now_unix() - persisted.created_at_unix > OAUTH_PENDING_TTL_SECS {
            let _ = clear_pending_oauth();
            return Err("Sign-in expired. Click Continue with Google again.".to_string());
        }

        if let Some(state) = params.get("state") {
            if state != &persisted.state {
                return Err("OAuth state mismatch — try signing in again".to_string());
            }
        }

        let callback_tokens = if let Some(code) = params.get("code").filter(|v| !v.is_empty()) {
            self.exchange_auth_code(code, &persisted.verifier).await?
        } else if let (Some(access_token), Some(refresh_token)) = (
            params
                .get("access_token")
                .filter(|v| !v.is_empty())
                .cloned(),
            params
                .get("refresh_token")
                .filter(|v| !v.is_empty())
                .cloned(),
        ) {
            if self.config.supabase_auth {
                return Err("Google sign-in did not return a PKCE authorization code".into());
            }
            SupabaseTokenResponse {
                access_token,
                refresh_token,
                expires_in: None,
                user: None,
            }
        } else {
            return Err("OAuth callback was missing credentials. Confirm vox://auth/callback is allow-listed in Supabase Auth redirect URLs.".to_string());
        };

        let _ = clear_pending_oauth();
        self.establish_session(callback_tokens).await
    }

    pub async fn sign_in_with_google(&self, app: AppHandle) -> Result<AuthState, String> {
        if self
            .oauth_in_progress
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("Sign-in already in progress".to_string());
        }

        let result = self.sign_in_with_google_inner(app).await;
        self.oauth_in_progress.store(false, Ordering::SeqCst);
        if let Ok(mut pending) = self.pending_oauth.lock() {
            *pending = None;
        }
        result
    }

    async fn sign_in_with_google_inner(&self, app: AppHandle) -> Result<AuthState, String> {
        let verifier = generate_code_verifier();
        let challenge = code_challenge(&verifier);
        let state = Uuid::new_v4().to_string();
        let redirect_uri = oauth_redirect_for_runtime(&self.config.oauth_redirect_uri);

        if !is_allowed_oauth_redirect(&redirect_uri) {
            return Err(
                "OAuth redirect must be vox://auth/callback (release) or http://127.0.0.1:17843/auth/callback (dev)"
                    .to_string(),
            );
        }

        let mut authorize =
            url::Url::parse(&format!("{}/auth/v1/authorize", self.config.supabase_url))
                .map_err(|e| format!("Invalid Supabase URL: {e}"))?;
        {
            let mut query = authorize.query_pairs_mut();
            query.append_pair("provider", "google");
            query.append_pair("redirect_to", &redirect_uri);
            query.append_pair("response_type", "code");
            query.append_pair("code_challenge", &challenge);
            query.append_pair("code_challenge_method", "S256");
            query.append_pair("state", &state);
        }

        let (tx, rx) = oneshot::channel::<Result<AuthState, String>>();
        {
            let mut pending = self
                .pending_oauth
                .lock()
                .map_err(|_| "Sign-in lock unavailable".to_string())?;
            *pending = Some(PendingOauth { tx });
        }
        save_pending_oauth(&PersistedOauth {
            state: state.clone(),
            verifier: verifier.clone(),
            created_at_unix: now_unix(),
        })?;

        // Debug builds and all Windows builds use the loopback listener.
        // On Windows, vox:// deep links only work when installed via NSIS.
        #[cfg(any(debug_assertions, windows))]
        let loopback_rx = if redirect_uri.starts_with("http://127.0.0.1:")
            || redirect_uri.starts_with("http://localhost:")
        {
            Some(spawn_oauth_loopback_listener()?)
        } else {
            None
        };

        app.opener()
            .open_url(authorize.as_str(), None::<&str>)
            .map_err(|e| format!("Could not open browser: {e}"))?;

        #[cfg(any(debug_assertions, windows))]
        if let Some(loopback_rx) = loopback_rx {
            let callback = match tokio::time::timeout(Duration::from_secs(180), loopback_rx).await {
                Ok(Ok(Ok(url))) => url,
                Ok(Ok(Err(err))) => return Err(err),
                Ok(Err(_)) => {
                    return Err("OAuth loopback listener failed unexpectedly".to_string());
                }
                Err(_) => {
                    return Err(
                        "Timed out waiting for Google in the browser (3 min). Make sure http://127.0.0.1:17843/auth/callback is in Supabase Auth → Redirect URLs, then try again."
                            .to_string(),
                    );
                }
            };
            return self.finish_oauth_from_url(&callback).await;
        }

        match tokio::time::timeout(Duration::from_secs(180), rx).await {
            Ok(Ok(Ok(state))) => Ok(state),
            Ok(Ok(Err(err))) => Err(err),
            Ok(Err(_)) | Err(_) => {
                // Do NOT clear persisted PKCE here — macOS often delivers vox:// late.
                // Keep polling keychain so a late callback can still finish sign-in.
                for _ in 0..60 {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    self.pull_session_from_store();
                    if self.current_session().is_some() {
                        return Ok(self.state());
                    }
                }
                Err(
                    "Waiting for Google… Quit Vox (Cmd+Q), then click “Open Vox” in the browser. Or click Continue with Google again from this app."
                        .to_string(),
                )
            }
        }
    }

    pub fn set_app_handle(&self, handle: tauri::AppHandle) {
        if let Ok(mut guard) = self.app.lock() {
            *guard = Some(handle);
        }
    }

    pub fn handle_unauthorized(&self) {
        let Ok(state) = self.sign_out() else { return };
        let handle = self.app.lock().ok().and_then(|guard| guard.clone());
        if let Some(handle) = handle {
            let _ = handle.emit("auth-state", &state);
        }
    }

    fn require_new_sign_in(&self, rejected: &StoredSession) {
        let Ok(current) = self.session.lock() else {
            return;
        };
        if !current
            .as_ref()
            .is_some_and(|session| session.refresh_token == rejected.refresh_token)
        {
            return;
        }
        self.reauth_required.store(true, Ordering::Relaxed);
        drop(current);
        let handle = self.app.lock().ok().and_then(|guard| guard.clone());
        if let Some(handle) = handle {
            let _ = handle.emit("auth-state", self.state());
        }
    }

    pub fn sign_out(&self) -> Result<AuthState, String> {
        if let Some(session) = self.current_session() {
            crate::device_cache::clear_user(&session.user_id);
        }
        if let Ok(mut guard) = self.session.lock() {
            *guard = None;
        }
        if let Some(app) = self.app.lock().ok().and_then(|guard| guard.clone()) {
            let _ = crate::session::end_call(
                app.clone(),
                app.state::<crate::session::SessionManager>(),
            );
            app.state::<crate::terminal::TerminalManager>().close();
        }
        let _ = clear_session();
        let _ = clear_pending_oauth();
        Ok(self.state())
    }

    fn fail_pending(&self, err: String) {
        if let Ok(mut pending) = self.pending_oauth.lock() {
            if let Some(pending) = pending.take() {
                let _ = pending.tx.send(Err(err));
            }
        }
    }

    async fn exchange_auth_code(
        &self,
        code: &str,
        verifier: &str,
    ) -> Result<SupabaseTokenResponse, String> {
        let url = format!("{}/auth/v1/token?grant_type=pkce", self.config.supabase_url);
        let body = serde_json::json!({
            "auth_code": code,
            "code_verifier": verifier,
        });

        let response = http_client()
            .post(&url)
            .header("apikey", &self.config.supabase_anon_key)
            .header(
                "authorization",
                format!("Bearer {}", self.config.supabase_anon_key),
            )
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Failed to finish Google sign-in: {e}"))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("Google sign-in failed ({status}): {text}"));
        }

        response
            .json::<SupabaseTokenResponse>()
            .await
            .map_err(|e| format!("Invalid Google sign-in response: {e}"))
    }

    /// Renews the Vox session from the stored Supabase refresh token when it
    /// is missing an expiry or expires within a day, so long-running links
    /// (the device socket) don't silently die when the token lapses.
    pub async fn refresh_if_expiring(&self) -> Result<(), String> {
        let _refresh = self.session_refresh.lock().await;
        let Some(session) = self.current_session() else {
            return Ok(());
        };
        let expiring = session
            .expires_at
            .as_deref()
            .and_then(|at| chrono::DateTime::parse_from_rfc3339(at).ok())
            .is_none_or(|at| {
                at.with_timezone(&chrono::Utc) - chrono::Utc::now() < chrono::Duration::days(1)
            });
        if !expiring {
            return Ok(());
        }

        self.renew_session(session).await
    }

    pub async fn connector_access_token(&self) -> Result<String, String> {
        self.connector_access_token_for(None).await
    }

    pub(crate) async fn connector_access_token_for(
        &self,
        owner: Option<&str>,
    ) -> Result<String, String> {
        use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};

        let _refresh = self.session_refresh.lock().await;
        let session = self
            .current_session()
            .filter(|session| owner.is_none_or(|owner| session.user_id == owner))
            .ok_or("Not signed in or account changed")?;
        let expiry = session
            .access_token
            .split('.')
            .nth(1)
            .and_then(|payload| URL_SAFE_NO_PAD.decode(payload).ok())
            .and_then(|payload| serde_json::from_slice::<serde_json::Value>(&payload).ok())
            .and_then(|claims| claims["exp"].as_i64());
        if expiry.is_some_and(|expiry| expiry > chrono::Utc::now().timestamp() + 60) {
            return Ok(session.access_token);
        }
        let user_id = session.user_id.clone();
        self.renew_session(session).await?;
        self.current_session()
            .filter(|current| current.user_id == user_id)
            .map(|current| current.access_token)
            .ok_or_else(|| "Not signed in".into())
    }

    async fn renew_session(&self, session: StoredSession) -> Result<(), String> {
        let url = format!(
            "{}/auth/v1/token?grant_type=refresh_token",
            self.config.supabase_url
        );
        let response = http_client()
            .post(&url)
            .header("apikey", &self.config.supabase_anon_key)
            .json(&serde_json::json!({ "refresh_token": session.refresh_token }))
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await
            .map_err(|e| format!("session refresh failed: {e}"))?;
        if !response.status().is_success() {
            let status = response.status();
            if self.config.supabase_auth && status.is_client_error() {
                let invalid_header = response
                    .headers()
                    .get("x-sb-error-code")
                    .and_then(|value| value.to_str().ok())
                    .is_some_and(refresh_requires_sign_in);
                let invalid_body = !invalid_header
                    && response
                        .json::<serde_json::Value>()
                        .await
                        .ok()
                        .is_some_and(|body| {
                            ["code", "error_code", "error"].iter().any(|key| {
                                body[*key].as_str().is_some_and(refresh_requires_sign_in)
                            })
                        });
                if invalid_header || invalid_body {
                    self.require_new_sign_in(&session);
                    return Err("Your session expired. Sign in again.".into());
                }
            }
            return Err(format!("session refresh rejected: {status}"));
        }
        let tokens = response
            .json::<SupabaseTokenResponse>()
            .await
            .map_err(|e| format!("invalid session refresh response: {e}"))?;
        self.establish_session(tokens).await.map(|_| ())
    }

    async fn establish_session(&self, tokens: SupabaseTokenResponse) -> Result<AuthState, String> {
        if self.config.supabase_auth {
            let user = fetch_supabase_user(&self.config, &tokens.access_token).await?;
            if user.is_anonymous || uuid::Uuid::parse_str(&user.id).map_or(true, |id| id.is_nil()) {
                return Err("Sign in with a verified Supabase account".into());
            }
            let (user_name, avatar_url) = parse_user_metadata_val(user.user_metadata.as_ref());
            return self.persist_session(StoredSession {
                access_token: tokens.access_token,
                refresh_token: tokens.refresh_token,
                user_id: user.id,
                email: user.email,
                vox_token: String::new(),
                expires_at: tokens
                    .expires_in
                    .and_then(chrono::TimeDelta::try_seconds)
                    .and_then(|ttl| chrono::Utc::now().checked_add_signed(ttl))
                    .map(|expiry| expiry.to_rfc3339()),
                has_phone: false,
                phone_verified: false,
                user_name,
                avatar_url,
            });
        }
        let (user_id, email, mut user_name, mut avatar_url) = match tokens.user {
            Some(user) => {
                let (name, avatar) = parse_user_metadata_val(user.user_metadata.as_ref());
                (user.id, user.email, name, avatar)
            }
            None => {
                let me = fetch_supabase_user(&self.config, &tokens.access_token).await?;
                let (name, avatar) = parse_user_metadata_val(me.user_metadata.as_ref());
                (me.id, me.email, name, avatar)
            }
        };

        if user_name.is_none() || avatar_url.is_none() {
            let (jwt_name, jwt_avatar) = extract_metadata_from_jwt(&tokens.access_token);
            if user_name.is_none() {
                user_name = jwt_name;
            }
            if avatar_url.is_none() {
                avatar_url = jwt_avatar;
            }
        }

        let exchange = exchange_with_core(&self.config, &tokens.access_token).await?;

        self.persist_session(StoredSession {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            user_id: exchange.user_id.to_string(),
            email: email.or(Some(user_id)),
            vox_token: exchange.token,
            expires_at: Some(exchange.expires_at),
            has_phone: exchange.has_phone,
            phone_verified: exchange.phone_verified,
            user_name,
            avatar_url,
        })
    }

    fn persist_session(&self, session: StoredSession) -> Result<AuthState, String> {
        save_session(&session)?;
        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(session);
            self.reauth_required.store(false, Ordering::Relaxed);
        }
        Ok(self.state())
    }
}

#[tauri::command]
pub fn get_auth_state(auth: State<'_, AuthManager>) -> AuthState {
    auth.state()
}

#[tauri::command]
pub async fn sign_in_with_google(
    app: AppHandle,
    auth: State<'_, AuthManager>,
) -> Result<AuthState, String> {
    auth.sign_in_with_google(app).await
}

#[tauri::command]
pub fn sign_out(app: AppHandle, auth: State<'_, AuthManager>) -> Result<AuthState, String> {
    app.state::<crate::meeting_recording::RecordingState>()
        .stop();
    app.state::<crate::meeting_models::MeetingModelsState>()
        .cancel();
    auth.sign_out()
}

#[derive(Serialize)]
struct LinkPhoneRequest<'a> {
    phone_number: &'a str,
}

#[derive(Deserialize)]
struct LinkPhoneResponse {
    #[allow(dead_code)]
    user_id: Uuid,
    #[allow(dead_code)]
    merged: bool,
}

impl AuthManager {
    pub async fn link_phone(&self, phone_number: String) -> Result<AuthState, String> {
        let session = self
            .current_session()
            .ok_or_else(|| "Not signed in".to_string())?;
        let url = format!("{}/v1/me/phone", self.config.api_url);
        let response = http_client()
            .post(&url)
            .header("authorization", format!("Bearer {}", session.vox_token))
            .json(&LinkPhoneRequest {
                phone_number: &phone_number,
            })
            .send()
            .await
            .map_err(|e| format!("Failed to reach Vox API: {e}"))?;

        if response.status() == reqwest::StatusCode::CONFLICT {
            return Err(verification_error(response.status()));
        }
        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("Could not save phone number ({status}): {text}"));
        }
        let _: LinkPhoneResponse = response
            .json()
            .await
            .map_err(|e| format!("Invalid phone link response: {e}"))?;

        let mut updated = session;
        updated.has_phone = true;
        updated.phone_verified = false;
        save_session(&updated)?;
        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(updated);
        }
        Ok(self.state())
    }
}

#[tauri::command]
pub async fn link_phone(
    phone_number: String,
    auth: State<'_, AuthManager>,
) -> Result<AuthState, String> {
    auth.link_phone(phone_number).await
}

#[derive(Deserialize)]
struct StartVerificationResponse {
    #[serde(default)]
    phone_last4: Option<String>,
}

fn verification_error(status: reqwest::StatusCode) -> String {
    match status.as_u16() {
        400 => "That code is invalid or has expired.".to_string(),
        404 => "Add a phone number first.".to_string(),
        409 => "That number is already verified on another Vox account.".to_string(),
        429 => "Too many codes requested. Try again later.".to_string(),
        502 | 503 => "We couldn't send the code right now. Try again in a moment.".to_string(),
        _ => format!("Verification failed ({status})."),
    }
}

impl AuthManager {
    pub async fn start_phone_verification(&self) -> Result<String, String> {
        let session = self
            .current_session()
            .ok_or_else(|| "Not signed in".to_string())?;
        let response = reqwest::Client::new()
            .post(format!("{}/v1/me/phone/verify/start", self.config.api_url))
            .header("authorization", format!("Bearer {}", session.vox_token))
            .json(&serde_json::json!({}))
            .send()
            .await
            .map_err(|e| format!("Failed to reach Vox API: {e}"))?;
        if !response.status().is_success() {
            return Err(verification_error(response.status()));
        }
        let body: StartVerificationResponse = response
            .json()
            .await
            .map_err(|e| format!("Invalid verification response: {e}"))?;
        Ok(body.phone_last4.unwrap_or_default())
    }

    pub async fn confirm_phone_verification(&self, code: String) -> Result<AuthState, String> {
        let session = self
            .current_session()
            .ok_or_else(|| "Not signed in".to_string())?;
        let response = reqwest::Client::new()
            .post(format!(
                "{}/v1/me/phone/verify/confirm",
                self.config.api_url
            ))
            .header("authorization", format!("Bearer {}", session.vox_token))
            .json(&serde_json::json!({ "code": code.trim() }))
            .send()
            .await
            .map_err(|e| format!("Failed to reach Vox API: {e}"))?;
        if !response.status().is_success() {
            return Err(verification_error(response.status()));
        }
        let mut updated = session;
        updated.phone_verified = true;
        save_session(&updated)?;
        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(updated);
        }
        Ok(self.state())
    }
}

#[tauri::command]
pub async fn start_phone_verification(auth: State<'_, AuthManager>) -> Result<String, String> {
    auth.start_phone_verification().await
}

#[tauri::command]
pub async fn confirm_phone_verification(
    code: String,
    auth: State<'_, AuthManager>,
) -> Result<AuthState, String> {
    auth.confirm_phone_verification(code).await
}

fn oauth_redirect_for_runtime(configured: &str) -> String {
    // On Windows (any build), vox:// deep links require the app to be installed
    // via the NSIS installer and the scheme registered in the registry.
    // Running the raw .exe never gets the OS callback, so always use the
    // loopback for reliability on Windows.
    #[cfg(windows)]
    {
        let trimmed = configured.trim();
        if trimmed.starts_with("http://127.0.0.1:") || trimmed.starts_with("http://localhost:") {
            return trimmed.to_string();
        }
        return DEV_OAUTH_LOOPBACK.to_string();
    }
    #[cfg(not(windows))]
    {
        #[cfg(debug_assertions)]
        {
            let trimmed = configured.trim();
            if trimmed.starts_with("http://127.0.0.1:") || trimmed.starts_with("http://localhost:")
            {
                return trimmed.to_string();
            }
            // Ignore production vox:// while developing — Launch Services owns that scheme.
            return DEV_OAUTH_LOOPBACK.to_string();
        }
        #[cfg(not(debug_assertions))]
        configured.trim().to_string()
    }
}

fn is_allowed_oauth_redirect(redirect_uri: &str) -> bool {
    url::Url::parse(redirect_uri)
        .ok()
        .is_some_and(|parsed| is_allowed_oauth_callback(&parsed))
}

fn is_allowed_oauth_callback(callback: &url::Url) -> bool {
    if callback.scheme() == OAUTH_SCHEME {
        return callback.host_str().unwrap_or("auth") == "auth" && callback.path() == "/callback";
    }
    if callback.scheme() == "http" {
        let host = callback.host_str().unwrap_or("");
        return (host == "127.0.0.1" || host == "localhost") && callback.path() == "/auth/callback";
    }
    false
}

#[cfg(any(debug_assertions, windows))]
fn spawn_oauth_loopback_listener() -> Result<oneshot::Receiver<Result<url::Url, String>>, String> {
    let (tx, rx) = oneshot::channel();
    tauri::async_runtime::spawn(async move {
        let result = accept_oauth_loopback_once().await;
        let _ = tx.send(result);
    });
    Ok(rx)
}

#[cfg(any(debug_assertions, windows))]
const DEV_OAUTH_SUCCESS_HTML: &str = include_str!("../assets/oauth_success.html");

#[cfg(any(debug_assertions, windows))]
async fn accept_oauth_loopback_once() -> Result<url::Url, String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = TcpListener::bind(("127.0.0.1", DEV_OAUTH_PORT))
        .await
        .map_err(|e| {
            format!(
                "Could not bind http://127.0.0.1:{DEV_OAUTH_PORT} for Google sign-in: {e}. Quit other Vox/dev instances and try again."
            )
        })?;

    let (mut socket, _) = listener
        .accept()
        .await
        .map_err(|e| format!("OAuth callback accept failed: {e}"))?;

    let mut buf = vec![0u8; 8192];
    let n = socket
        .read(&mut buf)
        .await
        .map_err(|e| format!("OAuth callback read failed: {e}"))?;
    let request = String::from_utf8_lossy(&buf[..n]);
    let request_line = request.lines().next().unwrap_or("");
    let path_and_query = request_line.split_whitespace().nth(1).unwrap_or("/");
    let callback = url::Url::parse(&format!(
        "http://127.0.0.1:{DEV_OAUTH_PORT}{path_and_query}"
    ))
    .map_err(|e| format!("Invalid OAuth callback path: {e}"))?;

    let body = DEV_OAUTH_SUCCESS_HTML;
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    let _ = socket.write_all(response.as_bytes()).await;
    let _ = socket.shutdown().await;
    Ok(callback)
}

async fn exchange_with_core(
    config: &PublicConfig,
    access_token: &str,
) -> Result<AuthExchangeResponse, String> {
    let url = format!("{}/v1/auth/exchange", config.api_url);
    let body = serde_json::json!({ "id_token": access_token });

    let response = http_client()
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Failed to reach Vox API: {e}"))?;

    if response.status().is_success() {
        return response
            .json::<AuthExchangeResponse>()
            .await
            .map_err(|e| format!("Invalid auth exchange response: {e}"));
    }

    let exchange_status = response.status();
    let exchange_body = response.text().await.unwrap_or_default();

    let me_url = format!("{}/v1/me", config.api_url);
    let me_response = http_client()
        .post(&me_url)
        .header("authorization", format!("Bearer {access_token}"))
        .send()
        .await
        .map_err(|e| format!("Failed to verify session with Vox API: {e}"))?;

    if !me_response.status().is_success() {
        let detail = if exchange_body.trim().is_empty() {
            "Core rejected the Supabase access token (often missing SUPABASE_URL / ES256 JWKS support on the API)."
                .to_string()
        } else {
            exchange_body
        };
        return Err(format!(
            "Could not create a Vox session ({exchange_status}): {detail}"
        ));
    }

    let me = me_response
        .json::<CoreMeResponse>()
        .await
        .map_err(|e| format!("Invalid /v1/me response: {e}"))?;

    Ok(AuthExchangeResponse {
        token: access_token.to_string(),
        user_id: me.user_id,
        expires_at: String::new(),
        has_phone: me.has_phone,
        phone_verified: me.phone_verified,
    })
}

async fn fetch_supabase_user(
    config: &PublicConfig,
    access_token: &str,
) -> Result<SupabaseUser, String> {
    let url = format!("{}/auth/v1/user", config.supabase_url);
    let response = http_client()
        .get(&url)
        .header("apikey", &config.supabase_anon_key)
        .header("authorization", format!("Bearer {access_token}"))
        .send()
        .await
        .map_err(|e| format!("Failed to load user profile: {e}"))?;

    if !response.status().is_success() {
        return Err("Signed in, but user profile could not be loaded".to_string());
    }

    response
        .json::<SupabaseUser>()
        .await
        .map_err(|e| format!("Invalid user profile: {e}"))
}

fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

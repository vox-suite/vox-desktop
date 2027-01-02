use crate::auth::AuthManager;
use base64::Engine as _;
use serde_json::Value;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::State;

const DEFAULT_TIMEOUT_MS: u64 = 8_000;
const MAX_TIMEOUT_MS: u64 = 200_000;
const CONNECTOR_TIMELINE_PREFIX: &str = "/v1/connector-accounts/timeline/";

fn http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(reqwest::Client::new)
}

async fn core_request(
    auth: &AuthManager,
    method: reqwest::Method,
    path: &str,
    query: &[(String, String)],
    body: Option<Value>,
    raw_body_base64: Option<String>,
    timeout: Duration,
) -> Result<Value, String> {
    let session = auth.current_session().ok_or("Not signed in")?;
    let config = auth.config();
    if config.supabase_auth {
        return Err("This feature requires the legacy Vox backend".into());
    }
    let url = format!("{}{}", config.api_url.trim_end_matches('/'), path);
    let mut req = http_client()
        .request(method, &url)
        .header("authorization", format!("Bearer {}", session.vox_token))
        .timeout(timeout)
        .query(query);
    if let Some(encoded) = raw_body_base64 {
        if path != "/v1/connectors/google/takeout/upload" || encoded.len() > 140_000_000 {
            return Err("invalid binary upload".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(|_| "invalid upload encoding")?;
        if bytes.len() > 100 * 1024 * 1024 {
            return Err("upload exceeds 100 MiB".into());
        }
        req = req
            .header("content-type", "application/octet-stream")
            .body(bytes);
    } else if let Some(body) = body {
        req = req.json(&body);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        auth.handle_unauthorized();
    }
    if !status.is_success() {
        return Err(format!("{path} failed: {status}"));
    }
    if status == reqwest::StatusCode::NO_CONTENT {
        return Ok(Value::Null);
    }
    resp.json::<Value>().await.map_err(|e| e.to_string())
}

fn valid_path(path: &str) -> bool {
    path.starts_with("/v1/")
        && !path.contains("..")
        && !path.contains("//")
        && !path.contains(['?', '#', '\\'])
}

fn connector_timeline_path(path: &str, supabase_auth: bool) -> Option<String> {
    if !supabase_auth {
        return None;
    }
    path.strip_prefix("/v1/timeline/")
        .map(|suffix| format!("{CONNECTOR_TIMELINE_PREFIX}{suffix}"))
}

pub(crate) fn connector_endpoint(base: &str, path: &str) -> Result<url::Url, String> {
    let base = url::Url::parse(base).map_err(|_| "Invalid connector API URL")?;
    let loopback = match base.host() {
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        _ => false,
    };
    if !(base.scheme() == "https" || (base.scheme() == "http" && loopback))
        || !base.has_host()
        || base.query().is_some()
        || base.fragment().is_some()
        || !base.username().is_empty()
        || base.password().is_some()
    {
        return Err("Invalid connector API URL".into());
    }
    base.join(path)
        .map_err(|_| "Invalid connector request".into())
}

async fn connector_request(
    auth: &AuthManager,
    method: reqwest::Method,
    path: &str,
    query: &[(String, String)],
    body: Option<Value>,
    timeout: Duration,
) -> Result<Value, String> {
    let token = auth.connector_access_token().await?;
    connector_request_with_token(auth, &token, method, path, query, body, timeout).await
}

pub(crate) async fn connector_request_with_token(
    auth: &AuthManager,
    token: &str,
    method: reqwest::Method,
    path: &str,
    query: &[(String, String)],
    body: Option<Value>,
    timeout: Duration,
) -> Result<Value, String> {
    let url = connector_endpoint(&auth.config().connector_api_url, path)?;
    static CLIENT: OnceLock<Result<reqwest::Client, reqwest::Error>> = OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
        })
        .as_ref()
        .map_err(|_| "Connector API client could not start")?;
    let request = client
        .request(method, url)
        .bearer_auth(token)
        .query(query)
        .timeout(timeout);
    let request = if let Some(body) = body {
        request.json(&body)
    } else {
        request
    };
    let response = request
        .send()
        .await
        .map_err(|_| "Connector API is unreachable")?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("Connector request failed: {status}"));
    }
    if matches!(
        status,
        reqwest::StatusCode::ACCEPTED | reqwest::StatusCode::NO_CONTENT
    ) {
        return Ok(Value::Null);
    }
    response
        .json()
        .await
        .map_err(|_| "Invalid connector API response".into())
}

#[tauri::command]
pub async fn core_http(
    method: String,
    path: String,
    query: Option<Vec<(String, String)>>,
    body: Option<Value>,
    raw_body_base64: Option<String>,
    timeout_ms: Option<u64>,
    auth: State<'_, AuthManager>,
) -> Result<Value, String> {
    let method = match method.to_ascii_uppercase().as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "PATCH" => reqwest::Method::PATCH,
        "DELETE" => reqwest::Method::DELETE,
        _ => return Err("unsupported method".to_string()),
    };
    if !valid_path(&path) {
        return Err("invalid path".to_string());
    }
    let timeout =
        Duration::from_millis(timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).min(MAX_TIMEOUT_MS));
    let path = connector_timeline_path(&path, auth.config().supabase_auth).unwrap_or(path);
    if path == "/v1/connector-accounts" || path.starts_with("/v1/connector-accounts/") {
        let delete_revision = method == reqwest::Method::DELETE
            && path
                .strip_prefix("/v1/connector-accounts/blueprints/")
                .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok())
            && matches!(query.as_deref(), Some([(key, value)]) if key == "revision" && value.parse::<i64>().is_ok_and(|n| n>0));
        if raw_body_base64.is_some()
            || (query.is_some() && !delete_revision && !path.starts_with(CONNECTOR_TIMELINE_PREFIX))
        {
            return Err("Invalid connector request".into());
        }
        return connector_request(
            &auth,
            method,
            &path,
            query.as_deref().unwrap_or(&[]),
            body,
            timeout,
        )
        .await;
    }
    core_request(
        &auth,
        method,
        &path,
        query.as_deref().unwrap_or(&[]),
        body,
        raw_body_base64,
        timeout,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeline_uses_connector_origin_only_for_supabase_sessions() {
        assert_eq!(
            connector_timeline_path("/v1/timeline/events/days", true).as_deref(),
            Some("/v1/connector-accounts/timeline/events/days")
        );
        assert!(connector_timeline_path("/v1/timeline/events", false).is_none());
        assert!(connector_timeline_path("/v1/timeline-other/events", true).is_none());
    }
}

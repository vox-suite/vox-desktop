//! Temporary capture queue. No completed actions are retained on device.
use crate::{auth::AuthManager, credential_cache, sync_client};
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

#[derive(Default)]
pub struct Capture(pub Mutex<Option<String>>);
static WRITE: Mutex<()> = Mutex::new(());
const SERVICE: &str = "com.voxagent.desktop.kram";
const UNAVAILABLE: &str = "Could not protect the pending action";

#[tauri::command]
pub fn take_kram_capture(state: State<'_, Capture>) -> Option<String> {
    state.0.lock().ok()?.take()
}

fn directory(app: &AppHandle, owner: &str) -> Result<PathBuf, String> {
    let id = Uuid::parse_str(owner).map_err(|_| "Sign in to Vox")?;
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| UNAVAILABLE)?
        .join("kram-pending")
        .join(id.to_string()))
}

fn key(owner: &str, create: bool) -> Result<aead::LessSafeKey, String> {
    let _guard = WRITE.lock().map_err(|_| UNAVAILABLE)?;
    let secret = match credential_cache::read(SERVICE, owner)? {
        Some(v) => STANDARD.decode(v).map_err(|_| UNAVAILABLE)?,
        None if create => {
            let mut bytes = vec![0u8; 32];
            SystemRandom::new()
                .fill(&mut bytes)
                .map_err(|_| UNAVAILABLE)?;
            let password = STANDARD.encode(&bytes);
            keyring::Entry::new(SERVICE, owner)
                .and_then(|entry| entry.set_password(&password))
                .map_err(|_| UNAVAILABLE)?;
            credential_cache::remember(SERVICE, owner, Some(password));
            bytes
        }
        None => return Err(UNAVAILABLE.into()),
    };
    Ok(aead::LessSafeKey::new(
        aead::UnboundKey::new(&aead::AES_256_GCM, &secret).map_err(|_| UNAVAILABLE)?,
    ))
}

fn protect(key: &aead::LessSafeKey, owner: &str, body: &Value) -> Result<Vec<u8>, String> {
    let mut bytes = serde_json::to_vec(body).map_err(|_| UNAVAILABLE)?;
    let mut nonce = [0u8; 12];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| UNAVAILABLE)?;
    key.seal_in_place_append_tag(
        aead::Nonce::assume_unique_for_key(nonce),
        aead::Aad::from(owner.as_bytes()),
        &mut bytes,
    )
    .map_err(|_| UNAVAILABLE)?;
    Ok([nonce.as_slice(), bytes.as_slice()].concat())
}
fn unprotect(key: &aead::LessSafeKey, owner: &str, bytes: &mut [u8]) -> Option<Value> {
    if bytes.len() < 28 {
        return None;
    }
    let (nonce, body) = bytes.split_at_mut(12);
    let plain = key
        .open_in_place(
            aead::Nonce::try_assume_unique_for_key(nonce).ok()?,
            aead::Aad::from(owner.as_bytes()),
            body,
        )
        .ok()?;
    serde_json::from_slice(plain).ok()
}

async fn send(auth: &AuthManager, owner: &str, body: Value, file: &Path) -> Result<bool, String> {
    let Ok(token) = auth.connector_access_token_for(Some(owner)).await else {
        return Ok(false);
    };
    let response = sync_client::connector_request_with_token(
        auth,
        &token,
        reqwest::Method::POST,
        if body.get("action_id").is_some() {
            "/v1/connector-accounts/kram/finish"
        } else {
            "/v1/connector-accounts/kram"
        },
        &[],
        Some(body),
        Duration::from_secs(6),
    )
    .await;
    match response {
        Ok(v) if v["ok"] == true => {
            let _ = fs::remove_file(file);
            reload();
            Ok(true)
        }
        Err(msg)
            if msg.starts_with("Connector request failed: 400 ")
                || msg.starts_with("Connector request failed: 422 ") =>
        {
            Err("Check the entry and try again".into())
        }
        _ => Ok(false),
    }
}

#[tauri::command]
pub async fn record_kram(
    app: AppHandle,
    auth: State<'_, AuthManager>,
    owner: String,
    body: Value,
) -> Result<&'static str, String> {
    if auth.current_session().as_ref().map(|s| &s.user_id) != Some(&owner) {
        return Err("Account changed".into());
    }
    let id = body["operation_id"]
        .as_str()
        .and_then(|v| Uuid::parse_str(v).ok())
        .ok_or("Invalid capture")?;
    let dir = directory(&app, &owner)?;
    let file = dir.join(format!("{id}.pending"));
    let data = protect(&key(&owner, true)?, &owner, &body)?;
    fs::create_dir_all(&dir).map_err(|_| UNAVAILABLE)?;
    let tmp = dir.join(format!("{id}.tmp"));
    let mut out = fs::File::create(&tmp).map_err(|_| UNAVAILABLE)?;
    out.write_all(&data)
        .and_then(|_| out.sync_all())
        .and_then(|_| fs::rename(&tmp, &file))
        .map_err(|_| UNAVAILABLE)?;
    match tokio::time::timeout(Duration::from_secs(3), send(&auth, &owner, body, &file)).await {
        Ok(Ok(true)) => Ok("Recorded"),
        Ok(Err(error)) => {
            let _ = fs::remove_file(file);
            Err(error)
        }
        _ => Ok("Queued"),
    }
}

pub async fn supervise(app: AppHandle) {
    let auth = app.state::<AuthManager>();
    #[cfg(target_os = "macos")]
    let mut last = None;
    let mut interval = tokio::time::interval(Duration::from_secs(30));
    loop {
        interval.tick().await;
        #[cfg(target_os = "macos")]
        {
            let current = auth.current_session().map(|s| s.user_id);
            if last
                .as_ref()
                .is_none_or(|(id, at): &(Option<String>, std::time::Instant)| {
                    *id != current || at.elapsed() > Duration::from_secs(3600)
                })
            {
                let ready = if current.is_none() {
                    clear_widget();
                    true
                } else {
                    provision_widget(&auth, None).await.is_ok()
                };
                last = ready.then(|| (current, std::time::Instant::now()));
            }
        }
        let Some(owner) = auth.current_session().map(|s| s.user_id) else {
            continue;
        };
        let Ok(dir) = directory(&app, &owner) else {
            continue;
        };
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for file in entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "pending"))
        {
            let Ok(mut bytes) = fs::read(&file) else {
                continue;
            };
            let Ok(key) = key(&owner, false) else { break };
            if let Some(body) = unprotect(&key, &owner, &mut bytes) {
                if matches!(send(&auth, &owner, body, &file).await, Ok(false)) {
                    break;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pending_captures_are_private() {
        let key =
            aead::LessSafeKey::new(aead::UnboundKey::new(&aead::AES_256_GCM, &[1; 32]).unwrap());
        let data = serde_json::json!({"book":"Dune"});
        let mut bytes = protect(&key, "owner", &data).unwrap();
        assert_ne!(bytes, protect(&key, "owner", &data).unwrap());
        assert!(unprotect(&key, "other", &mut bytes.clone()).is_none());
        assert_eq!(unprotect(&key, "owner", &mut bytes), Some(data));
    }
}

fn reload() {
    #[cfg(target_os = "macos")]
    unsafe {
        extern "C" {
            fn vox_refresh_actions();
        }
        vox_refresh_actions()
    }
}
#[cfg(target_os = "macos")]
fn widget_file() -> Option<PathBuf> {
    Some(
        PathBuf::from(std::env::var_os("HOME")?)
            .join("Library/Application Support/com.voxagent.desktop/ActionWidget/session.json"),
    )
}
pub fn clear_widget() {
    #[cfg(target_os = "macos")]
    if let Some(file) = widget_file() {
        let _guard = WRITE.lock().ok();
        let _ = fs::remove_file(file);
        reload();
    }
}
#[tauri::command]
pub async fn refresh_actions(auth: State<'_, AuthManager>, accent: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    provision_widget(&auth, Some(accent)).await?;
    Ok(())
}

// Only a short-lived, Actions-only capability crosses the extension boundary.
// Neither the sign-in token nor the refresh token is shared with WidgetKit.
#[cfg(target_os = "macos")]
async fn provision_widget(auth: &AuthManager, accent: Option<String>) -> Result<(), String> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let path = widget_file().ok_or(UNAVAILABLE)?;
    let owner = auth.current_session().ok_or(UNAVAILABLE)?.user_id;
    let previous: Option<Value> = fs::read(&path)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok());
    if previous.as_ref().is_some_and(|v| v["owner"] != owner) {
        clear_widget()
    }
    let token = auth.connector_access_token_for(Some(&owner)).await?;
    let reply = sync_client::connector_request_with_token(
        auth,
        &token,
        reqwest::Method::POST,
        "/v1/connector-accounts/kram/ticket",
        &[],
        None,
        Duration::from_secs(6),
    )
    .await?;
    let ticket = reply["ticket"].as_str().ok_or(UNAVAILABLE)?;
    let endpoint = sync_client::connector_endpoint(
        &auth.config().connector_api_url,
        "/v1/connector-accounts/kram/",
    )?;
    let _guard = WRITE.lock().map_err(|_| UNAVAILABLE)?;
    if auth.current_session().map(|s| s.user_id).as_ref() != Some(&owner) {
        return Err(UNAVAILABLE.into());
    }
    let latest: Option<Value> = fs::read(&path)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok());
    let accent = accent
        .as_deref()
        .or_else(|| latest.as_ref()?.get("accent")?.as_str())
        .unwrap_or("blue");
    let config = serde_json::json!({"ticket":ticket,"owner":owner,"endpoint":endpoint.as_str(),"accent":accent});
    let dir = path.parent().ok_or(UNAVAILABLE)?;
    fs::create_dir_all(dir)
        .and_then(|_| fs::set_permissions(dir, fs::Permissions::from_mode(0o700)))
        .map_err(|_| UNAVAILABLE)?;
    let tmp = dir.join(Uuid::new_v4().to_string());
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&tmp)
        .map_err(|_| UNAVAILABLE)?;
    file.write_all(config.to_string().as_bytes())
        .and_then(|_| fs::rename(&tmp, &path))
        .map_err(|_| UNAVAILABLE)?;
    reload();
    Ok(())
}

use crate::auth::AuthManager;
use tauri::{AppHandle, Emitter, Manager};

/// Keeps only URLs using the `vox://` custom scheme (OAuth callbacks and Kram drafts).
fn is_vox_scheme(url: &url::Url) -> bool {
    url.scheme() == "vox"
}

/// Shared filter used by every deep-link entry point (single-instance argv,
/// initial `setup()` check, `RunEvent::Opened`, `RunEvent::Reopen`) so the
/// `vox://` scheme check lives in exactly one place.
pub fn filter_vox_urls(urls: impl IntoIterator<Item = url::Url>) -> Vec<url::Url> {
    urls.into_iter().filter(is_vox_scheme).collect()
}

pub fn handle_vox_urls(app: &AppHandle, urls: &[url::Url]) {
    // The OS hands us the URL without bringing the app forward, so the user
    // is left staring at the browser until they manually switch — raise and
    // focus the window ourselves, the same way clicking the Dock icon would.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    // Each callback must outlive this loop iteration inside the spawned
    // `async move` task, so the clone is required despite the lint.
    #[allow(clippy::unnecessary_to_owned)]
    for callback in urls.iter().cloned() {
        if callback.host_str() == Some("kram") {
            if let Some(mode) = capture_mode(&callback) {
                if let Ok(mut pending) = app.state::<crate::kram::Capture>().0.lock() {
                    *pending = Some(mode);
                }
                let _ = app.emit("kram-open", ());
            }
            continue;
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let auth = app.state::<AuthManager>();
            match auth.finish_oauth_from_url(&callback).await {
                Ok(state) => {
                    let _ = app.emit("auth-state", &state);
                }
                Err(err) => {
                    eprintln!("oauth callback failed ({callback}): {err}");
                    let _ = app.emit("auth-error", err);
                }
            }
        });
    }
}

fn capture_mode(url: &url::Url) -> Option<String> {
    if url.scheme() != "vox" || url.host_str() != Some("kram") || url.path() != "/capture" {
        return None;
    }
    let mut query = url.query_pairs();
    let (name, mode) = query.next()?;
    (name == "mode"
        && query.next().is_none()
        && matches!(mode.as_ref(), "pages" | "push" | "once" | "ten" | "day"))
    .then(|| mode.into_owned())
}
#[cfg(test)]
#[test]
fn kram_only_opens_known_drafts() {
    let mode = |s: &str| capture_mode(&url::Url::parse(s).unwrap());
    assert_eq!(mode("vox://kram/capture?mode=ten").as_deref(), Some("ten"));
    assert!(mode("vox://kram/capture?mode=ten&submit=true").is_none());
    assert!(mode("vox://auth/callback?mode=day").is_none());
}

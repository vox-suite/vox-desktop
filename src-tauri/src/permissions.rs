use objc2_core_location::CLAuthorizationStatus as Location;
use std::ffi::{c_char, CStr};
use tauri::AppHandle;

extern "C" {
    fn vox_scoped_slack() -> bool;
    fn vox_ax_trusted() -> bool;
    fn vox_microphone() -> *const c_char;
    fn vox_notifications() -> *const c_char;
    fn vox_request_microphone();
}

pub(crate) fn microphone_state() -> &'static str {
    // Static status literal only. This query never requests access.
    unsafe { CStr::from_ptr(vox_microphone()).to_str().unwrap_or("unknown") }
}

#[derive(serde::Serialize)]
pub struct Status {
    microphone: &'static str,
    notifications: &'static str,
    slack: &'static str,
    location: &'static str,
}

#[tauri::command]
pub async fn permission_status(app: AppHandle) -> Result<Status, String> {
    let location = match crate::macos_location::authorization_status(&app).await {
        Ok(Location::NotDetermined) => "pending",
        Ok(Location::AuthorizedAlways | Location::AuthorizedWhenInUse) => "allowed",
        Ok(Location::Denied) => "denied",
        Ok(Location::Restricted) => "restricted",
        _ => "unknown",
    };
    // Native strings are static literals. Global AX trust cannot tell us
    // whether Slack alone is authorized on systems with scoped grants.
    tokio::task::spawn_blocking(move || unsafe {
        Status {
            location,
            microphone: microphone_state(),
            notifications: CStr::from_ptr(vox_notifications())
                .to_str()
                .unwrap_or("unknown"),
            slack: if vox_scoped_slack() {
                "scoped"
            } else if vox_ax_trusted() {
                "allowed"
            } else {
                "denied"
            },
        }
    })
    .await
    .map_err(|e| e.to_string())
}

pub fn settings_url(kind: &str, scoped: bool) -> Result<String, String> {
    let pane = match kind {
        "microphone" => "com.apple.preference.security?Privacy_Microphone",
        "audio" => "com.apple.preference.security?Privacy_ScreenCapture",
        "location" => "com.apple.preference.security?Privacy_LocationServices",
        "notifications" => "com.apple.Notifications-Settings.extension",
        "slack" if scoped => "com.apple.preference.security?Privacy",
        "slack" => "com.apple.preference.security?Privacy_Accessibility",
        _ => return Err("Unknown permission".into()),
    };
    Ok(format!("x-apple.systempreferences:{pane}"))
}

pub fn slack_settings() -> Result<String, String> {
    settings_url("slack", unsafe { vox_scoped_slack() })
}

#[tauri::command]
pub async fn permission_action(app: AppHandle, kind: String, request: bool) -> Result<(), String> {
    if request {
        return match kind.as_str() {
            "microphone" => app
                .run_on_main_thread(|| unsafe { vox_request_microphone() })
                .map_err(|e| e.to_string()),
            "notifications" => {
                let rx = crate::desktop_notifications::request_permission(&app)?;
                crate::desktop_notifications::await_permission(rx).await
            }
            "location" => crate::macos_location::request_authorization(&app),
            _ => Err("No native prompt available".into()),
        };
    }
    let url = settings_url(&kind, unsafe { vox_scoped_slack() })?;
    let result = std::process::Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .map_err(|e| e.to_string())?;
    if result.success() {
        Ok(())
    } else {
        Err("Cannot open System Settings".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_panes_and_scoped_slack() {
        assert!(settings_url("https://example.org", false).is_err());
        assert!(settings_url("slack", true).unwrap().ends_with("?Privacy"));
        assert!(settings_url("slack", false)
            .unwrap()
            .ends_with("?Privacy_Accessibility"));
    }
}

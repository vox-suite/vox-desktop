use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNUserNotificationCenter,
};
use tauri::AppHandle;
use uuid::Uuid;

type PermissionReply = tokio::sync::oneshot::Receiver<Result<bool, String>>;

// A denial is a valid decision. The guide reads the resulting authorization
// status separately so it can direct the user to Settings.
fn authorization_result(granted: bool, failed: bool) -> Result<bool, String> {
    if failed {
        Err("Notification request failed".into())
    } else {
        Ok(granted)
    }
}

pub(crate) fn request_permission(app: &AppHandle) -> Result<PermissionReply, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        if NSBundle::mainBundle().bundleIdentifier().is_none() {
            let _ = tx.send(Err("Notification access requires the Vox app bundle".into()));
            return;
        }
        let reply = std::sync::Mutex::new(Some(tx));
        let completed = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            if let Some(tx) = reply.lock().unwrap().take() {
                let _ = tx.send(authorization_result(granted.as_bool(), !error.is_null()));
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert,
                &completed,
            );
    })
    .map_err(|e| e.to_string())?;
    Ok(rx)
}

pub async fn await_permission(rx: PermissionReply) -> Result<(), String> {
    tokio::time::timeout(std::time::Duration::from_secs(65), rx)
        .await
        .map_err(|_| "Notification request timed out".to_string())?
        .map_err(|_| "Notification request cancelled".to_string())?
        .map(|_| ())
}

#[cfg(test)]
mod permission_tests {
    use super::*;
    #[tokio::test]
    async fn denial_is_a_decision_but_errors_and_missing_callbacks_fail() {
        assert_eq!(authorization_result(false, false), Ok(false));
        let (tx, rx) = tokio::sync::oneshot::channel();
        tx.send(authorization_result(false, true)).unwrap();
        assert!(await_permission(rx).await.is_err());
        let (tx, rx) = tokio::sync::oneshot::channel();
        drop(tx);
        assert!(await_permission(rx).await.is_err());
    }
}

pub(crate) fn started(app: &AppHandle, id: Uuid) {
    send(
        app,
        format!("meeting-{id}-start"),
        "Vox is taking notes",
        "Recording is on. Carry on with your meeting.",
    );
}

pub(crate) fn ended(app: &AppHandle, id: Uuid, captured: bool) {
    let (title, body) = if captured {
        (
            "Meeting wrapped",
            "Recording is off. Vox is writing your transcript in Meetings.",
        )
    } else {
        (
            "Recording ended early",
            "Open Meetings to check what Vox captured.",
        )
    };
    send(app, format!("meeting-{id}-end"), title, body);
}

pub(crate) fn sync_failed(app: &AppHandle, id: Uuid, provider: &str) {
    let title = match provider {
        "github" => "GitHub sync failed",
        "spotify" => "Spotify sync failed",
        "devrev" => "DevRev sync failed",
        "google-calendar" | "google_calendar" => "Google Calendar sync failed",
        "gmail" => "Gmail sync failed",
        "youtube" => "YouTube sync failed",
        "steam" => "Steam sync failed",
        _ => "Account sync failed",
    };
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if NSBundle::mainBundle().bundleIdentifier().is_none() {
            return;
        }
        let completed = RcBlock::new(move |granted: Bool, _: *mut NSError| {
            if granted.as_bool() {
                send(
                    &handle,
                    format!("connector-{id}-sync-failed"),
                    title,
                    "Open Connections to check the account and try again.",
                );
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert,
                &completed,
            );
    });
}

fn send(app: &AppHandle, id: String, title: &'static str, body: &'static str) {
    let _ = app.run_on_main_thread(move || {
        if NSBundle::mainBundle().bundleIdentifier().is_none() {
            return;
        }
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&id),
            &content,
            None,
        );
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&request, None);
    });
}

use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNUserNotificationCenter,
};
use tauri::AppHandle;
use uuid::Uuid;

pub(crate) fn request_permission(app: &AppHandle) {
    let _ = app.run_on_main_thread(|| {
        if NSBundle::mainBundle().bundleIdentifier().is_none() {
            return;
        }
        let completed = RcBlock::new(|_: Bool, _: *mut NSError| {});
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert,
                &completed,
            );
    });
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

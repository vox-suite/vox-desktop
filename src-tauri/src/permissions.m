#import <AVFoundation/AVFoundation.h>
#import <ApplicationServices/ApplicationServices.h>
#import <UserNotifications/UserNotifications.h>

bool vox_scoped_slack(void) {
    return [NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){27,3,0}];
}

bool vox_ax_trusted(void) { return AXIsProcessTrusted(); }

const char *vox_microphone(void) {
    switch ([AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio]) {
        case AVAuthorizationStatusAuthorized: return "allowed";
        case AVAuthorizationStatusRestricted: return "restricted";
        case AVAuthorizationStatusDenied: return "denied";
        case AVAuthorizationStatusNotDetermined: return "pending";
        default: return "unknown";
    }
}

// Only called on a blocking worker. Never wait for a user decision here.
const char *vox_notifications(void) {
    @autoreleasepool {
        if (!NSBundle.mainBundle.bundleIdentifier) return "unknown";
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block const char *status = "unknown";
        [UNUserNotificationCenter.currentNotificationCenter getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
            switch (settings.authorizationStatus) {
                case UNAuthorizationStatusAuthorized:
                    status = settings.alertSetting == UNNotificationSettingEnabled ? "allowed" : "quiet";
                    break;
                case UNAuthorizationStatusProvisional: status = "quiet"; break;
                case UNAuthorizationStatusDenied: status = "denied"; break;
                case UNAuthorizationStatusNotDetermined: status = "pending"; break;
                default: break;
            }
            dispatch_semaphore_signal(done);
        }];
        if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC))) return "unknown";
        return status;
    }
}

void vox_request_microphone(void) {
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL __unused granted) {}];
}

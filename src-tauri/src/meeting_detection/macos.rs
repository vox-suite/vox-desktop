use std::{collections::BTreeMap, ffi::c_void, mem::size_of, ptr::NonNull};

use objc2_core_audio::{
    kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyElementMain,
    kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject, kAudioProcessPropertyIsRunningInput,
    kAudioProcessPropertyIsRunningOutput, kAudioProcessPropertyPID, AudioObjectGetPropertyData,
    AudioObjectGetPropertyDataSize, AudioObjectHasProperty, AudioObjectID,
    AudioObjectPropertyAddress, AudioObjectPropertySelector,
};

use super::CallApp;

extern "C" {
    fn proc_pidpath(pid: i32, buffer: *mut c_void, size: u32) -> i32;
}

fn address(selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain,
    }
}

fn read<T>(
    id: AudioObjectID,
    selector: AudioObjectPropertySelector,
    values: &mut [T],
) -> Option<usize> {
    let mut property = address(selector);
    let available = size_of::<T>().checked_mul(values.len())?;
    let mut bytes = u32::try_from(available).ok()?;
    // The selector determines the POD type. The initialized slice bounds the output.
    let status = unsafe {
        AudioObjectGetPropertyData(
            id,
            NonNull::from(&mut property),
            0,
            std::ptr::null(),
            NonNull::from(&mut bytes),
            NonNull::new(values.as_mut_ptr().cast())?,
        )
    };
    (status == 0 && bytes as usize <= available && bytes as usize % size_of::<T>() == 0)
        .then_some(bytes as usize / size_of::<T>())
}

fn scalar<T: Default>(id: AudioObjectID, selector: AudioObjectPropertySelector) -> Option<T> {
    let mut value = T::default();
    (read(id, selector, std::slice::from_mut(&mut value))? == 1).then_some(value)
}

pub(super) fn supported() -> bool {
    let mut selector = address(kAudioHardwarePropertyProcessObjectList);
    // The selector exists on macOS versions with process-level Core Audio activity.
    unsafe {
        AudioObjectHasProperty(
            kAudioObjectSystemObject as AudioObjectID,
            NonNull::from(&mut selector),
        )
    }
}

fn process_ids() -> Option<Vec<AudioObjectID>> {
    let system = kAudioObjectSystemObject as AudioObjectID;
    let mut selector = address(kAudioHardwarePropertyProcessObjectList);
    let mut size = 0u32;
    // The HAL reports the byte size of an array of AudioObjectIDs.
    let status = unsafe {
        AudioObjectGetPropertyDataSize(
            system,
            NonNull::from(&mut selector),
            0,
            std::ptr::null(),
            NonNull::from(&mut size),
        )
    };
    if status != 0 || size > 256 * 1024 {
        return None;
    }
    let count = size as usize / size_of::<AudioObjectID>();
    if count == 0 {
        return Some(vec![]);
    }
    let mut processes = vec![0; count];
    let read = read(
        system,
        kAudioHardwarePropertyProcessObjectList,
        &mut processes,
    )?;
    processes.truncate(read);
    Some(processes)
}

fn app_for_path(path: &str) -> Option<CallApp> {
    let (bundle, _) = path.split_once(".app/Contents/")?;
    let name = bundle.rsplit('/').next()?;
    match name {
        "zoom.us" | "Zoom Workplace" => Some(CallApp::Zoom),
        "Slack" => Some(CallApp::Slack),
        "Google Chrome" | "Google Chrome Beta" => Some(CallApp::Chrome),
        "Chromium" => Some(CallApp::Chromium),
        "Microsoft Edge" => Some(CallApp::Edge),
        "Brave Browser" => Some(CallApp::Brave),
        "Arc" => Some(CallApp::Arc),
        "Firefox" => Some(CallApp::Firefox),
        _ => None,
    }
}

fn app_for_pid(pid: i32) -> Option<CallApp> {
    let mut path = [0u8; 4096];
    // proc_pidpath fills a caller-owned buffer and reports the number of bytes written.
    let size = unsafe { proc_pidpath(pid, path.as_mut_ptr().cast(), path.len() as u32) };
    if size <= 0 {
        return None;
    }
    let bytes = path.get(..usize::try_from(size).ok()?)?;
    let bytes = bytes.split(|byte| *byte == 0).next()?;
    app_for_path(std::str::from_utf8(bytes).ok()?)
}

pub(super) fn active_calls() -> Vec<CallApp> {
    let mut streams = BTreeMap::<CallApp, (bool, bool)>::new();
    for process in process_ids().unwrap_or_default() {
        let input: u32 = scalar(process, kAudioProcessPropertyIsRunningInput).unwrap_or(0);
        let output: u32 = scalar(process, kAudioProcessPropertyIsRunningOutput).unwrap_or(0);
        if input == 0 && output == 0 {
            continue;
        }
        let Some(app) = scalar(process, kAudioProcessPropertyPID).and_then(app_for_pid) else {
            continue;
        };
        let (has_input, has_output) = streams.entry(app).or_default();
        *has_input |= input != 0;
        *has_output |= output != 0;
    }
    streams
        .into_iter()
        .filter_map(|(app, (input, output))| (input && output).then_some(app))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_browser_audio_helpers_without_attributing_other_apps() {
        assert_eq!(app_for_path("/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper"), Some(CallApp::Chrome));
        assert_eq!(
            app_for_path("/Applications/Slack.app/Contents/MacOS/Slack"),
            Some(CallApp::Slack)
        );
        assert_eq!(
            app_for_path("/Applications/Vox.app/Contents/MacOS/vox-desktop"),
            None
        );
    }
}

// A shared browser process can still contain several tabs. Only scope the tap
// when the owning application has one unambiguous active output process.
pub(crate) fn output_pid(name: &str) -> Option<u32> {
    let app = match name {
        "slack" => CallApp::Slack,
        "meet" => CallApp::Chrome,
        _ => return None,
    };
    let mut found = None;
    for process in process_ids()? {
        if scalar::<u32>(process, kAudioProcessPropertyIsRunningOutput).unwrap_or(0) == 0 {
            continue;
        }
        let Some(pid) = scalar::<i32>(process, kAudioProcessPropertyPID) else {
            continue;
        };
        if app_for_pid(pid) != Some(app) {
            continue;
        }
        if found.is_some_and(|p| p != pid) {
            return None;
        }
        found = Some(pid);
    }
    u32::try_from(found?).ok().filter(|p| *p > 0)
}

pub(super) fn observe_slack(enabled: std::sync::Arc<std::sync::atomic::AtomicBool>) {
    use vox_meeting_recorder::signals::Frame;
    extern "C" {
        fn vox_slack_frame(out: *mut u8, capacity: usize) -> i32;
    }
    let dir = crate::meet_host::directory();
    if vox_meeting_store::private_dir(&dir).is_err() {
        return;
    }
    let path = dir.join("slack");
    let mut buf = [0u8; 2048];
    loop {
        // The function writes at most buf.len() bytes and retains no pointers.
        let size = if enabled.load(std::sync::atomic::Ordering::Relaxed) {
            unsafe { vox_slack_frame(buf.as_mut_ptr(), buf.len()) }
        } else {
            0
        };
        if size > 0 {
            if let Ok(frame) = serde_json::from_slice::<Frame>(&buf[..size as usize]) {
                let _ = frame.write(&path);
            }
        } else {
            let _ = std::fs::remove_file(&path);
        }
        std::thread::sleep(std::time::Duration::from_millis(if size > 0 {
            160
        } else {
            1100
        }));
    }
}

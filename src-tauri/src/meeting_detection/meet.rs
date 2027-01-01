//! A call-scoped observer. It never starts recording or writes the extension's file.
use super::CallApp;
use std::{
    ffi::CStr,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread::{self, JoinHandle},
    time::Duration,
};
use vox_meeting_recorder::signals::Frame;

const BROWSERS: &[(&str, &CStr, Option<CallApp>)] = &[
    ("meet", c"com.google.Chrome", Some(CallApp::Chrome)),
    ("meet", c"com.google.Chrome.beta", Some(CallApp::Chrome)),
    ("meet-edge", c"com.microsoft.edgemac", Some(CallApp::Edge)),
    ("meet-brave", c"com.brave.Browser", Some(CallApp::Brave)),
    (
        "meet-arc",
        c"company.thebrowser.Browser",
        Some(CallApp::Arc),
    ),
    (
        "meet-chromium",
        c"org.chromium.Chromium",
        Some(CallApp::Chromium),
    ),
    (
        "meet-firefox",
        c"org.mozilla.firefox",
        Some(CallApp::Firefox),
    ),
    ("meet-safari", c"com.apple.Safari", None),
];

pub(super) fn adapter(app: CallApp) -> Option<&'static str> {
    BROWSERS.iter().find(|b| b.2 == Some(app)).map(|b| b.0)
}

pub(super) fn browser_for_adapter(name: &str) -> Option<CallApp> {
    BROWSERS.iter().find(|b| b.0 == name)?.2
}

fn probe(bundle: &CStr) -> Option<Frame> {
    extern "C" {
        fn vox_meet_frame(bundle: *const std::ffi::c_char, out: *mut u8, capacity: usize) -> i32;
    }
    let mut buf = [0u8; 2048];
    // The reader is synchronous, bounds the write and retains neither pointer.
    let n = unsafe { vox_meet_frame(bundle.as_ptr(), buf.as_mut_ptr(), buf.len()) };
    serde_json::from_slice(buf.get(..usize::try_from(n).ok()?)?).ok()
}

pub(crate) struct Observer {
    done: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    path: PathBuf,
}

impl Drop for Observer {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Release);
        if let Some(thread) = self.thread.take() {
            thread.thread().unpark();
            let _ = thread.join();
        }
        let _ = std::fs::remove_file(&self.path);
    }
}

fn sample(browser: &str) -> Option<Frame> {
    let mut frames = BROWSERS
        .iter()
        .filter(|b| b.0 == browser)
        .filter_map(|b| probe(b.1));
    let first = frames.next()?;
    if frames.next().is_some() {
        return Some(Frame::default());
    }
    Some(first)
}

// Called on the already blocking capture worker. A manual room recording or a
// non-Meet browser call keeps its ordinary capture path when no Meet is found.
pub(crate) fn observe(
    dir: &Path,
    requested: Option<&str>,
    manual: bool,
) -> Option<(PathBuf, Observer)> {
    let browser = match requested {
        Some("meet") => "meet",
        Some(other) if BROWSERS.iter().any(|b| b.0 == other) => {
            sample(other)?;
            other
        }
        None if manual => {
            let mut active = BROWSERS.iter().filter(|b| probe(b.1).is_some());
            let first = active.next()?.0;
            if active.next().is_some() {
                // Never fall back to an ungated room microphone when several
                // browsers show joined Meet calls. No writer means unknown mute.
                let path = dir.join("meet-ambiguous");
                let _ = std::fs::remove_file(&path);
                return Some((
                    path.clone(),
                    Observer {
                        done: Arc::new(AtomicBool::new(true)),
                        thread: None,
                        path,
                    },
                ));
            }
            first
        }
        _ => return None,
    };
    let extension = dir.join("meet");
    let chrome = browser == "meet";
    let path = if chrome {
        dir.join("meet-ax")
    } else {
        dir.join(browser)
    };
    let adapter = if chrome {
        extension.clone()
    } else {
        path.clone()
    };
    let browser = browser.to_owned();
    vox_meeting_store::private_dir(dir).ok()?;
    let _ = std::fs::remove_file(&path);
    // The manual probe may have taken time to check other browsers. Only
    // the recording worker's fresh observations can release mic samples.
    let done = Arc::new(AtomicBool::new(false));
    let stop = done.clone();
    let output = path.clone();
    let thread = thread::Builder::new()
        .name("meet-accessibility".into())
        .spawn(move || {
            while !stop.load(Ordering::Acquire) {
                let state = if chrome && Frame::read(&extension).is_some() {
                    None
                } else {
                    sample(&browser)
                };
                if let Some(frame) = state {
                    let _ = frame.write(&output);
                } else {
                    let _ = std::fs::remove_file(&output);
                }
                thread::park_timeout(Duration::from_millis(220));
            }
        })
        .ok();
    Some((adapter, Observer { done, thread, path }))
}

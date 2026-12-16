# Vox macOS WebKit fix

This is the library source from crates.io wry 0.57.0 with the main-thread
response delivery fix adapted from [Wry PR 1988](https://github.com/tauri-apps/wry/pull/1988).
Only src/wkwebview/class/url_scheme_handler.rs differs under src. The example
targets are omitted. Keep both upstream licenses with the source.

A worker can finish an IPC request after WebKit has stopped it. Queue validation,
response delivery and cleanup on the main thread with WebKit cancellation.
Recheck the task identity before each callback, including didFinish.

When tauri-runtime-wry supports a release containing upstream commit
53c99f5dfa3ba5227f73ca2f45290a9c27db439d, remove the Cargo patch and this
directory together. Check cargo tree -i wry --locked and exercise cancellation
of in-flight IPC during window reload in a macOS release build.

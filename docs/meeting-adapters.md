# Meet and Slack recording on macOS

Vox observes meeting controls and associates changes in the active speaker with the computer audio sample clock. Recording, skip and rejoin preferences are unchanged. Speaker names are display labels, not verified identities.

## Setup

1. Open Settings → Meeting recording → Mute detection and speaker names.
2. For Google Meet, click **Show Meet extension**. This registers the running binary as a Chrome native messaging host. In Chrome, open `chrome://extensions`, enable Developer mode, select **Load unpacked** and choose the revealed folder. Reload Meet. Keep the app in a stable location and repeat registration after moving it.
3. For Slack on macOS 27.3, select **Privacy & Security → System & App Protection Override**, add Vox and choose Slack only. On earlier versions, use macOS Accessibility. Grant microphone and system audio access for capture. The observer currently recognizes English controls. Slack can expose different labels across versions and window modes.
4. Check the mic state in Settings during a test call. **Mic excluded** means the app cannot establish your mute state. Resolve that before relying on local speech.

## Capture boundaries

- Automatically detected Google Chrome and Slack recordings require an explicit unmuted state to include microphone samples. Other sites in Chrome also lose microphone audio when there is no connected Meet adapter. Other browsers, Zoom, and manual recordings started without an observed call still use ordinary microphone capture. A manual recording binds to an observed adapter only at startup.
- A short in-memory queue lets Vox silence pending audio around mute transitions. Heartbeats expire after 1.35 seconds. The gate preserves sample indices. This is a best-effort approximation of what the conferencing service transmits. Very short changes, delayed events and incorrect application indicators can defeat it.
- The recorder requests process loopback when exactly one matching output PID is active at startup. Otherwise it uses system output. A Chrome process may serve multiple tabs. It does not retarget a new PID mid-call.
- Only one active remote name is accepted per sample. At least 75% of a turn must be covered with no competing name. The other turns retain device labels. There is no persistent voice profile. Local audio does not establish the identity of a speaker.
- Desktop requests word timing from Core. Updated Core runs Gemini Transcribe 1 in verbatim mode, splits turns on speaker changes, pauses and sentence boundaries, and uses the existing translation pass when needed. Speaker cluster IDs never cross request boundaries. The first 30-second request negotiates subsequent windows of up to five minutes per source. Older Core versions continue with 30-second Flash-Lite clips. A silent first window can leave a lane on short clips.
- Names travel with saved segments, transcript exports, the authorized transcript view and the updated recap request. The recap treats them as untrusted context. They confer no task ownership or access.
- Roll out Core first. The development build and unpacked extension do not update the installed Vox app. Verify macOS permissions, the active binary path and the extension version on each target machine.

## Verification still required

For both platforms, run a real two-person call, alternate speakers, rapidly mute and unmute, speak a unique phrase while muted, minimize the window, change audio routes, share a screen and reconnect. Confirm the private phrase is absent from the recorded microphone track, request payload and transcript. Check call boundaries, speaker labels and recap evidence against a human reference. Re-test after meeting app UI changes.

## Benchmark on 18 December 2026

The synthetic call lasted 318.65 seconds and contained 828 scripted English words. Three macOS voices read four variations of one planning conversation on two synchronized tracks with brief overlaps. WER uses lowercase alphanumeric tokens, including number formatting differences. Start errors use the median absolute error of matched sentence-opening words. Repeated passages can confuse text alignment. Flash-Lite uses turn starts and Transcribe uses word starts. These are individual runs, not production estimates.

| Method | Requests | WER | Matched starts / 56 | Median start error | Serial seconds |
|---|---:|---:|---:|---:|---:|
| Flash-Lite, separate 30 s clips | 22 | 5.31% | 55 | 94 ms | 53.29 |
| Flash-Lite, whole mix | 1 | 1.45% | 56 | 232 ms | 9.90 |
| Flash-Lite, 90 s mixed windows | 4 | 2.17% | 56 | 92 ms | 16.06 |
| Flash-Lite, two attachments in one request | 1 | 66.91% | 11 | 199858 ms | 7.34 |
| Flash-Lite, whole tracks separately | 2 | 32.25% | 36 | 40182 ms | 12.54 |
| Flash-Lite, separate 30 s then 300 s | 4 | 15.22% | 39 | 40020 ms | 15.94 |
| Transcribe 1, whole mix | 1 | 1.93% | 56 | 62 ms | 7.84 |
| Transcribe 1, whole tracks separately | 2 | 3.14% | 54 | 68 ms | 12.23 |
| Transcribe 1, separate 30 s then 300 s | 4 | 3.38% | 52 | 56 ms | 13.82 |

A separate 90-second per-source Flash-Lite run timed out. An earlier exploratory Flash prompt scored 1.57% on full separate tracks. The large change with the Core prompt is another reason to avoid relying on generated times for sparse tracks. The Transcribe timing run used word annotations. A plain-text run lacks word times and cannot measure timing. These runs measure recognition, not the final grouped turns, speaker identity, capture quality, translation or recaps.

**Decision.** Keep two sources for microphone exclusion, evidence and simultaneous speech. Use Transcribe 1 for timing, retain an early preview and bound the retry cost of longer calls. The whole mix had lower WER but lost the source boundary. Evaluate a mixed correction pass separately before adding its cost.

The local-only Whisper base replay used a frozen 26-minute excerpt. Serial wall times were 16.03 s for the whole mix, 20.29 s for two full tracks, 25.98 s for the selected window schedule and 83.68 s for 104 independent 30-second calls. Each invocation starts a new CLI process. There was no human reference for this call, so no real-call accuracy claim is warranted.

From vox-core, run `python3 scripts/benchmark_recording.py --long --cloud` with GEMINI_API_KEY for synthetic cloud tests or add `--timed` to restrict them to Transcribe. The separate `scripts/benchmark_local_replay.py DIRECTORY --seconds 1560` script reads local mic.wav and system.wav and uses the prototype Whisper installation. Both scripts require ffmpeg. Cloud tests have no private audio input option.

# Meet and Slack recording on macOS

Vox observes meeting controls and associates changes in the active speaker with the computer audio sample clock. Recording, skip and rejoin preferences are unchanged. Speaker names are display labels, not verified identities.

## Setup

1. Open **Settings → General → macOS permissions → Set up permissions** to review recording and optional Meet and Slack controls.
2. The Chrome extension and registered native host provide the primary Meet signal. A fresh extension frame always takes precedence, including ambiguous speaker or mute states. Without it, Vox can read a visible Meet page using macOS Accessibility.
3. On macOS 27.3 or later, select **Privacy & Security → System & App Protection Override**, add Vox and select only the Meet browser or Slack as needed. On earlier versions, use macOS Accessibility. Grant microphone and system audio access for capture. The observer currently recognizes English controls. Slack can expose different labels across versions and window modes.
4. The permission guide checks authorization only. It cannot verify live mute detection. **Mic excluded** means the app cannot establish your mute state. Resolve that before relying on local speech.

## Capture boundaries

- Automatically detected Google Chrome and Slack recordings require an explicit unmuted state to include microphone samples. Other sites in Chrome also lose microphone audio when there is no connected Meet adapter. Other browsers use the mute gate if Meet is observed at startup. Zoom and manual recordings started without an observed call still use ordinary microphone capture. A manual recording binds to an observed adapter only at startup.
- A short in-memory queue lets Vox silence pending audio around mute transitions. Heartbeats expire after 1.35 seconds. The gate preserves sample indices. This is a best-effort approximation of what the conferencing service transmits. Very short changes, delayed events and incorrect application indicators can defeat it.
- The recorder requests process loopback when exactly one matching output PID is active at startup. Otherwise it uses system output. A Chrome process may serve multiple tabs. It does not retarget a new PID mid-call.
- Only one active remote name is accepted per sample. At least 75% of the time when a remote speaker is talking alone must be covered with no competing name. Other turns initially retain device labels. Vox stores a voice profile only after explicit enrollment in Speech tools. Local audio does not establish the identity of a speaker.
- Desktop requests word timing from Core. Updated Core runs Gemini Transcribe 1 in verbatim mode, splits turns on speaker changes, pauses and sentence boundaries, and uses the existing translation pass when needed. Speaker cluster IDs never cross request boundaries. The first 30-second request negotiates subsequent windows of up to five minutes per source. Older Core versions continue with 30-second Flash-Lite clips. A silent first window can leave a lane on short clips.
- Remote names travel with saved segments, transcript exports, the authorized transcript view and the updated recap request. The recap treats them as untrusted context. They confer no task ownership or access.
- Roll out Core first. The development build and unpacked extension do not update the installed Vox app. Verify macOS permissions, the active binary path and the extension version on each target machine.

## Simultaneous speech and offline recovery

Vox processes microphone and computer previews independently. Each has its own checkpoint, cache and retry delay. The microphone path still waits for playback samples for echo cancellation when available. Times are relative to each device capture. The clocks are not guaranteed to align exactly.

For cloud-enabled recordings Gemini remains the first choice. Core orders word timestamps and keeps a speaker’s interleaved words together during an interruption. Speaker identifiers apply only within one Gemini response. Desktop keeps the original track, utterance times and evidence IDs. It avoids combining words from competing remote turns into a false match when removing microphone echoes.

For turns that overlap **on the same track**, Desktop checks the intervals in which only that turn is active. A partially overlapped turn needs at least 750 ms and at least half its duration in clear intervals for a platform name. Conflicting names or the same name on both simultaneous remote turns cause Vox to withhold the ambiguous labels. A microphone turn never borrows a remote tile name. Two people speaking throughout the same mixed audio can remain indistinguishable.

If the connection fails during final transcription, Vox uses an already installed, verified Whisper Base model for missing windows. This also applies to temporary service outages, throttling and provider failures after chunk retries. Existing Gemini results are reused. Local output never enters the Gemini cache. Live previews continue to retry the cloud service while recording. A missing model leaves the capture pending for retry. Use **Set up local speech** before going offline. No models are downloaded during fallback. Authorization failures and cancellations stop processing.

A cloud-enabled recording still syncs its transcript and requests its recap when connected. Fallback does not undo prior uploads. Start a local recording to keep audio processing on the device. Manual cloud transcription still requires explicit opt-in.

## Google Meet fallback

The observer runs during capture. It does not start a recording. It checks Chrome, Chrome Beta, Chromium, Edge, Brave, Arc and Firefox for detected browser calls. Manual recording also checks Safari. The observer requires a browser-exposed HTTPS web area on meet.google.com and a Leave call or Leave meeting button. English microphone controls must indicate an unmuted microphone before the gate opens. A hidden tab, different UI language or missing Accessibility attributes can prevent detection. The observer writes only a short-lived call state and at most one display name. It never stores a page URL, a window tree or screenshots.

## Rename a speaker

After a recording finishes syncing, open **Transcript**, select a speaker label, edit it and choose **Save name**. Vox changes all matching labels on that track in the selected meeting. It rejects empty names, conflicting labels and edits based on an older transcript revision. The saved transcript, exports and permitted transcript search use the corrected name. Existing recap text, task ownership and audio stay unchanged. Publish the updated Core API before releasing Desktop.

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

## Local speaker matching after transcription

The desktop runs one optional CPU pass after both transcripts are saved and before audio cleanup. It uses [NVIDIA TitaNet Large](https://huggingface.co/nvidia/speakerverification_en_titanet_large) through sherpa-onnx. The model is a 101 MB ONNX conversion under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The setup code pins the size and SHA-256 digest. The approach and Meet tile marker were informed by [Yogurt](https://github.com/FrigadeHQ/yogurt/tree/13509d86b68c4133b48d8afedd436ef1e2a4e6bb/app/src/main/voices).

- For Google Meet, reload the updated Chrome extension and refresh the Meet tab. Explicit speaking indicators take priority over tile classes. The desktop can check a name or fill a gap once at least two remote speakers each have two clear named turns of two seconds or longer totaling at least six seconds. This correction pass uses only names observed in this recording. Other call adapters with remote names can use the same pass.
- For an in-person meeting, start a manual recording without an active call adapter. When the computer track has no transcribed speech, Vox groups voices on the microphone track. Speaker numbers start at 1 for each recording. Automatic calls, recordings with an adapter, and recordings with computer speech never receive numbered microphone labels.
- The local voice model uses up to two of the longest clear intervals per turn and leaves an 80 ms margin around interruptions. Intervals shorter than 750 ms are excluded. At least half the turn must remain, and the two sides must agree. Only usable time counts toward voice matching thresholds. Simultaneous voices, short responses and multiple voices inside one turn can be missed or confused. Names and numbers are display hints. Numbered microphone labels appear in transcripts and exports and are excluded from Core's remote-name recap field.
- With Gemini, the first eligible meeting downloads the model if needed. With local transcription, use **Set up local speech** or **Speech settings → Download speaker model** for an existing bundled installation. Local transcription itself never downloads weights. If matching fails, existing labels and transcript processing continue. Cancellation retains the pending recording for retry.
- Inference uses the recording in the existing capture job. Meeting-derived embeddings stay in memory. Ordinary audio cleanup, Gemini uploads and account sync are unchanged. Vox never enrolls someone from a transcript, a rename or a call.

## Saved voices on macOS

Open **Meetings → Speech tools → Saved voices**. Choose a name and an 8–30 second audio sample containing just that person. Confirm their explicit permission for future recognition before choosing **Save voice**. Vox may need to download the verified TitaNet weights. The sample is decoded locally. Vox neither uploads it nor retains a copy. The original file remains where you chose it.

Vox stores the name, voice embedding, random identifier and consent time in the current account’s Mac Keychain entry. Signing out preserves that entry for the same account. **Forget → Confirm forget** removes the profile. Labels in previously saved transcripts, recaps and exports are unchanged. Review any misidentification in **Transcript** and rename the speaker if needed.

Only recordings started after enrollment are eligible. Vox looks for matches on the in-person microphone or remote call audio. The saved voice pass leaves existing speaker names alone. It requires a cosine similarity of at least 0.76, a lead of 0.15 over the nearest alternative and two turns of at least two seconds each or one turn of at least four seconds. These are heuristics. Uncertain turns can retain a number or device label. The voiceprint stays local. Matched names follow the same rules as other transcript labels, including sync, search, exports and remote speaker context in recaps.

## Compare transcription engines

In **Meetings → Speech tools → Benchmark**, select 1–60 seconds of speech in a browser-decodable audio file up to 16 MB. Use clear English speech with a checked reference transcript. Core may translate or transliterate other languages. Confirm permission for this one upload and choose **Compare transcripts**. Closing the benchmark cancels pending work. It cannot recall an upload that has already been sent.

Desktop converts the clip to mono PCM16 at 16 kHz once. Whisper Base runs locally first, using the verified model, which may require a 148 MB download. Gemini receives the same WAV through Core’s authenticated timed speech endpoint. Neither the reference nor the sample filename is sent. This operation creates no meeting or transcript history. Neither engine changes the default recording mode.

- **Word error** measures insertions, deletions and substitutions divided by the reference word count. Lower is better and extra words can push the score above 100%. Comparison normalizes Unicode, case and punctuation and works best for space-separated words.
- **Time** measures each engine separately. Whisper includes model startup. Gemini includes the network round trip. Both exclude file conversion and weight downloads.
- **Estimated fee** multiplies the clip duration by an editable rate. The default of $0.0032 per minute uses [Google’s blended Gemini Transcribe 1 estimate](https://ai.google.dev/gemini-api/docs/pricing#gemini-transcribe-1). Local Whisper has no API fee. Actual Gemini billing can differ. Translation, electricity and hardware are excluded.

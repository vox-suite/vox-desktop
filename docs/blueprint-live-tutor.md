# Live tutor in Blueprint

Start **Talk to Vox**, open **Blueprint**, then choose **Live tutor**. Ask for a worked problem. A request like “Show me how to integrate x times e to the x by parts” starts a new lesson. When Vox reaches the choice of variables, ask “Why did you choose x?” The selected row stays visible while Vox answers. Say **continue** or use **Continue** to hear the remainder of the same recording and finish the interrupted equation.

You can also use **Pause** or type a question in the sheet. Editing the sheet or selecting another line discards the remaining lesson. Leaving Blueprint or ending the call stops tutoring. The draft stays in memory until you close the app or sign out. The selected step and nearby text and equations go to the agent while tutor mode is active.

## How pacing works

Core plans the remaining questions once and works through one exercise at a time. The call owns the problem number and queue. A follow-up question leaves both intact. If a scheduled exercise fails, say “continue” to retry the same problem. Each step has a heading, an optional equation and one note. Bridge pairs the explanatory note with a spoken reading of supported equations. The sheet and speech use the same words. It sends each step with the first audio for that step. The following step waits for both a matching editor revision and a playback completion message. Speech recognition can interrupt playback and cancel work in progress. A follow-up question can produce an answer without inserting a row. Generated math and speech can still contain mistakes.

The generation limit is eight rows per exercise and up to 32 problems per request. Blueprint holds up to 2,048 rows. The maximum uninterrupted call length remains unmeasured. The [earlier eight-problem experiment](blueprint-live-voice.md) used independent writing and voice requests. Its timings do not describe this implementation.

## Writing and interruption timing

Desktop advertises `tutor_sync` during call setup. Bridge maps the generated expression to groups of spoken words and collects the synthesized step before playback. It subtracts the utterance origin from provider word times, associates them with the matching flush ID, and sends the resulting millisecond intervals with the line. Each symbol follows the part of the recording that speaks it. Fractions follow numerator, bar and denominator order. The note appears word by word with the active word underlined. Reduce Motion shows the complete equation immediately.

Timing is best effort. Bridge waits up to 1.2 seconds after synthesis for missing boundaries. Unsupported notation, unmatched glyphs or absent timings fall back to progressive writing paced by the clip duration. This wait and buffering the utterance can increase time between lines.

Desktop checks 20 ms frames from the echo-cancelled microphone. Four energetic frames out of five trigger a temporary audio hold. The recognizer confirms the interruption, clears queued playback and freezes the partial stroke. Desktop remembers the played milliseconds by row ID. A follow-up answer has no edit and preserves that position. Continue reuses the cached audio, discards its played prefix locally, and reopens the same line without inserting a duplicate. The call retains at most one replayable step in memory. When speech is not confirmed within 1.25 seconds, audio resumes automatically. A noisy room can cause a brief false pause.

## Reproduce the live interruption check

This opt-in macOS test uses the signed-in Vox Desktop account and consumes a production voice session. It requires the Desktop build dependencies and Playwright WebKit. From the Desktop repository run

```sh
export VOX_TUTOR_DIR="$(mktemp -d)"
node tests/blueprint-tutor-live.mjs --live &&
  node tests/blueprint-tutor-replay.mjs "$VOX_TUTOR_DIR"
```

The test sends synthetic speech in real time. It requests eight integration examples, interrupts at a middle word of the second equation with a spoken question and says “Continue” after the answer. It uses the real voice service and a production build of the Blueprint component in WebKit. A test transport replaces the Tauri window boundary. Audio playback acknowledgments follow the received audio duration. The test leaves microphones and speakers closed.

If a lesson ends early with an empty reply instead of a step, the live check fails. Run the replay command separately in that directory to inspect the completed steps. Use **Full sheet** to review each equation and click its timestamp to hear Vox.

Check `results.json` for timestamps, `step-*.png` for the sheet, and `live-tutor.html` for the offline replay. Treat the directory as private. For each step, add the browser render duration to the frame timestamp to estimate visibility. Compare to the first audio packet in that turn. This excludes cross-process delivery time and physical speaker latency. Measure interruption from the start of the caller's question to the local hold and separately to the clear message. The test compares the resumed audio sample by sample with the unplayed suffix and checks the preserved pen position. Review the generated equations and audio separately for accuracy.

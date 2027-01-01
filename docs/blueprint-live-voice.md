# Blueprint with live Vox voice

**Eight integration problems, 45 written steps, 15.6 seconds to finish writing.** The first voice response began 2.63 seconds after the end of the opening question. The first equation appeared at approximately 2.69 seconds. The voice started explaining the first actual problem at 12.63 seconds and was still on that problem when the sheet finished.

## What ran live

Vox Desktop's signed-in session connected to the deployed agent and voice bridge. The bridge negotiated 8 kHz µ-law audio and declined the Blueprint extension. The deployed Blueprint route returned 404. This measures a local test coordinating two real services. A single spoken request driving the native Blueprint workflow remains untested.

The test sent a synthetic spoken request for a one-sentence introduction through the desktop audio stream at real-time speed. No microphone or room audio was captured. The test supplied eight fixed integral questions, without worked examples or answers. Both channels received the questions as text. The written side requested one original solution per API call with fields for a heading, an equation and a teaching sentence. The voice side requested a brief explanation in words for each problem.

The writing test sent the eight requests serially beginning at the end of the opening speech. The voice session ran concurrently, with the next explanation requested after the previous audio's duration had elapsed. A local adapter parsed each completed solution and applied individual add operations to a production build of the Blueprint editor in headless WebKit. It never called the built-in sheet generator. All 45 equations passed KaTeX validation. Each solution arrived as a batch of five or six lines.

## Results

The run used an Apple M4 Pro with 48 GB of memory. This is one complete run, with eight per-problem observations. Connection setup took 3.03 seconds, excluding sign-in. The table starts the clock at the end of the recorded question, after the connection and greeting.

| Problem | Method | Lines | Agent response | Last line visible from start | Voice response | Narration |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Substitution | 5 | 2.63 s | 2.73 s | 1.68 s | 17.44 s |
| 2 | Integration by parts | 6 | 1.98 s | 4.70 s | 2.57 s | 14.72 s |
| 3 | Partial fractions | 5 | 1.47 s | 6.17 s | 1.48 s | 18.96 s |
| 4 | Power reduction | 6 | 1.87 s | 8.05 s | 1.90 s | 15.12 s |
| 5 | Improper integral | 6 | 2.01 s | 10.06 s | 4.48 s | 12.08 s |
| 6 | Completing the square | 5 | 1.99 s | 12.04 s | 1.47 s | 18.80 s |
| 7 | Repeated integration by parts | 6 | 1.76 s | 13.80 s | 1.47 s | 16.08 s |
| 8 | Trigonometric substitution | 6 | 1.80 s | 15.60 s | 3.28 s | 14.56 s |

- **Agent response** measures an individual written request through receipt of all its generated lines. First-line visibility took another 58–72 ms per batch. The browser checked that the first and last equations were in view across consecutive animation callbacks. Cumulative visibility estimates add the browser interval to the agent response timestamp, excluding small interprocess delays.
- **Voice response** measures each voice text request to the first audio packet. Median latency was 1.79 seconds. The original eight solutions contained 127.76 seconds of audio. With the introduction and gaps, the full playback clock reached 157.05 seconds after the opening prompt. This uses received audio and simulated playback acknowledgments. It excludes hardware speaker latency.
- **First attempt** generated 46 steps in 18.72 seconds. The longer opening request produced over 100 seconds of speech in one turn, exceeding the test recorder's initial bound. The completed run used a shorter opening question and raised the bound. These two runs do not establish a maximum lesson length.

## Accuracy and pacing

All eight written final answers checked out. In problem 3 the voice independently chose coefficients −1 and 4. They produce a numerator of 3x + 2. The written answer correctly used 2 and 1, giving 2(x + 2) + (x + 1) = 3x + 5. A separate voice request supplied only the reviewed equations. Vox returned the correct coefficients in 3.18 seconds to first audio, but omitted the absolute values when speaking the logarithms. The revised clip is 19.44 seconds long. The replay flags this and retains the absolute values on the sheet. No revised timing enters the original measurements.

The next integration should generate a single solution, validate the expressions, then use that same solution for speech and writing. Keep upcoming problems ready and reveal the current step with the audio. A user should also be able to read ahead.

## Reproduce on a signed-in test Mac

This opt-in test calls the live Vox service. It requires an active production Vox Desktop sign-in and may trigger a macOS Keychain prompt for the compiled test. Use a fresh directory with only a synthetic mono PCM prompt, 16 kHz, up to 15 seconds. From the Desktop repo with Node 24, the Rust build dependencies and Playwright WebKit installed, run the following.

```sh
export VOX_LESSON_DIR="$(mktemp -d)"
say -v Samantha -r 175 -o "$VOX_LESSON_DIR/input.aiff" 'Vox, please introduce our lesson on integration in just one short sentence.'
afconvert -f WAVE -d LEI16@16000 -c 1 "$VOX_LESSON_DIR/input.aiff" "$VOX_LESSON_DIR/input.wav"
node tests/blueprint-live.mjs --live
node tests/blueprint-replay.mjs "$VOX_LESSON_DIR"
open "$VOX_LESSON_DIR/lesson.html"
```

Inspect the output before sharing it. The recorder keeps the greeting, voice responses and generated equations in the test directory. The self-contained replay includes the opening, solutions and audio. **Replay writing** reconstructs when batches arrived alongside the opening and first spoken problem. The numbered buttons play the lesson one problem at a time. The step highlight uses approximate timing within each problem. Edits stay local to that page.

For a second take, review the generated math in results.json first. The following example sends the reviewed third problem's math back through the live voice session. Check the actual filename and listen before selecting a take. A short waiting cue may precede the answer.

```sh
VOX_LESSON_PROBLEM=3 cargo test --locked -p vox-desktop --lib bridge_voice::lesson_test::narrate_reviewed_math -- --ignored --nocapture
node tests/blueprint-replay.mjs "$VOX_LESSON_DIR" --review=3:part-3-0.wav
```

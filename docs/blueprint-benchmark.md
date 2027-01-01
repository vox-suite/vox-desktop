# Blueprint performance on long sheets

**2,048 entries fit on one editable sheet.** That's the current product limit. On an Apple M4 Pro with 48 GB of memory, the first visible equations or drawing appeared in a median of 33–34 ms after the browser received a compact instruction. The sheet draws more as you scroll. The editor rejected entry 2,049 without changing the draft.

[See the engine cutaway](previews/blueprint-engine.png) · [See the worked integrals](previews/blueprint-integrals.png) · [Download the samples](blueprint-benchmark.json)

## What Vox can create

In **Blueprint**, set **Example length** to 2,048 and select an example. Use **Line** to jump to any entry, then **Edit line** to revise it. Changes can be undone during the session. Drafts disappear on exit or sign-out.

- **Worked integrals** varies the parameters of six methods. Each line has a typeset integral, its answer and an explanation. All 2,048 expressions passed the math renderer test.
- **Four-stroke engine** draws a labeled cutaway at each sampled crank angle in an ideal 720° cycle. Twelve part explanations repeat at finer sampling intervals. For an overview, use the default 12 drawings.

A built-in example takes one instruction to generate locally. For custom work the agent can propose up to 64 operations within a 2,048-token response. A long original lesson takes multiple turns. Vox receives up to 32 nearby entries, prioritizing the selection. Jump to a distant line before asking Vox to edit it.

## Measured results

All times are milliseconds. The table uses medians except for the two 95th percentile columns. **First visible** includes **Create**. At 2,048 entries the largest sampled set of mounted lines was 10 for integrals and 8 for the engine. The largest sampled voice context message across all sizes was 6,591 bytes, within the 8,192-byte limit.

| Browser | Sheet | Entries | Create | First visible | Jump | Jump p95 | Edit | Frame interval p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| WebKit | Integrals | 100 | 0 | 33 | 43 | 46 | 3 | 17 |
| WebKit | Integrals | 500 | 0 | 33 | 44 | 46 | 3 | 17 |
| WebKit | Integrals | 2,048 | 1 | 34 | 43 | 46 | 2 | 17 |
| WebKit | Engine | 100 | 0 | 33 | 33 | 45 | 22 | 17 |
| WebKit | Engine | 500 | 0 | 33 | 33 | 45 | 22 | 17 |
| WebKit | Engine | 2,048 | 1 | 33 | 33 | 45 | 23 | 17 |
| Chromium | Integrals | 100 | 0.3 | 33.3 | 33.4 | 34.2 | 33.1 | 16.7 |
| Chromium | Integrals | 500 | 0.8 | 33.3 | 33.3 | 34 | 33.3 | 16.8 |
| Chromium | Integrals | 2,048 | 2.9 | 33.4 | 33.3 | 34 | 33 | 16.8 |
| Chromium | Engine | 100 | 0.2 | 33.2 | 33.4 | 33.8 | 33.2 | 16.7 |
| Chromium | Engine | 500 | 0.9 | 33.3 | 33.3 | 33.8 | 33.1 | 16.8 |
| Chromium | Engine | 2,048 | 3 | 33.3 | 33.4 | 33.6 | 33.1 | 16.7 |

## How to interpret the numbers

Playwright ran a production build of the Blueprint editor in isolation at 1,100 × 820 in headless WebKit 26.6 and Chromium 153.0.8010.12. Each browser warmed up with 30 entries per topic. Each table row covers five trials starting with an empty sheet.

1. **Create** times validation and expansion of the instruction into the in-memory draft. A zero means the timer could not resolve the interval.
2. **First visible** requires the first line in view and an equation or engine SVG present across two animation callbacks. This approximates readiness. It excludes loading the app, network, model inference, speech recognition and playback. No live provider was configured.
3. **Jump** covers selecting the last, first, three-quarter, quarter and middle lines, with 25 jumps per table row. The test checks the selected line is in view.
4. **Edit** changes the middle label and checks the visible text. Each trial also verifies undo. Timing depends on where an operation falls in the browser frame cycle. A 2 ms edit sample does not imply the display refreshed in 2 ms.
5. **Scrolling** moves 150 pixels per animation callback for 24 callbacks per trial. At least one line intersected the viewport in all 1,440 samples. This check cannot detect every partial gap or dropped compositor frame.

The browser interaction tests also went directly to engine line 2,048, edited its explanation and undid the edit. Native voice unit tests cover delivery and interruption. A [separate live voice experiment](blueprint-live-voice.md) measures original solutions using the deployed voice and chat services with a local adapter.

## Reproduce

From the Desktop repository with Node.js 24 or newer, run the following commands. The benchmark starts its own temporary server.

```sh
npm ci
npx playwright install chromium webkit
npm run bench:blueprint -- /tmp/blueprint-results.json
node --test tests/blueprint.test.ts
```

To exercise the editor, start the development server on port 1432 and run these commands in a second terminal. The browser fixture simulates agent replies.

```sh
node tests/blueprint.browser.cjs
BLUEPRINT_WEBKIT=1 node tests/blueprint.browser.cjs
```

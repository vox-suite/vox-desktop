import { Buffer } from "node:buffer";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

const dir = process.argv[2];
const log = JSON.parse(readFileSync(join(dir, "results.json"), "utf8"));
const start = log.find((e) => e.event === "start").ms;
// A tutor can return an empty completion instead of another promised row.
// Preserve the failed assertion in the live runner and label partial replays.
const lastEvent = log.at(-1);
const partial =
  lastEvent?.event === "frame" &&
  lastEvent.data.blueprint.operations.length === 0;
if (!partial && lastEvent?.event !== "done")
  throw Error("Missing complete playback recording");
const duration = lastEvent.ms - start + (partial ? 3600 : 0);
const samples = new Int16Array((duration + 400) * 8);
function mix(file, ms, caller = false) {
  let wav = readFileSync(join(dir, file));
  if (caller) {
    const out = join(dir, file + ".8k.wav");
    execFileSync("afconvert", [
      "-f",
      "WAVE",
      "-d",
      "LEI16@8000",
      "-c",
      "1",
      join(dir, file),
      out,
    ]);
    wav = readFileSync(out);
  }
  let pos = 12;
  while (
    pos + 8 < wav.length &&
    wav.toString("ascii", pos, pos + 4) !== "data"
  ) {
    const size = wav.readUInt32LE(pos + 4);
    pos += 8 + size + (size % 2);
  }
  if (pos + 8 >= wav.length) throw Error("No PCM data");
  for (let i = 0; i < wav.readUInt32LE(pos + 4) / 2; i++) {
    const k = ms * 8 + i;
    samples[k] = Math.max(
      -32768,
      Math.min(
        32767,
        samples[k] + wav.readInt16LE(pos + 8 + i * 2) * (caller ? 0.7 : 1),
      ),
    );
  }
}
const prompts = JSON.parse(readFileSync(join(dir, "prompts.json"), "utf8"));
const reviewFile = join(dir, "review.json");
const review = existsSync(reviewFile)
  ? JSON.parse(readFileSync(reviewFile, "utf8"))
  : {};
const events = [];
const ink = log
  .filter((e) => e.event === "ink")
  .map((e) => ({ ms: e.ms - start, data: e.data }));
const previous = !ink.length;
// An onset after a completed turn has no buffered audio to pause.
const heldPlayback = (e) => e.event === "held" && e.data.played_ms > 0;
const hold = log.find(heldPlayback);
const gap = (name, idx = 0) => log.filter((e) => e.event === name)[idx]?.ms;
const sec = (ms) => (ms / 1000).toFixed(2) + " s";
let last;
let waiting = false;
for (const e of log) {
  const ms = e.ms - start;
  if (ms < 0) continue;
  if (["start", "interrupt", "resume"].includes(e.event)) {
    const name = e.event === "interrupt" ? "question" : e.event;
    mix(name + ".wav", ms, true);
    if (name === "resume") waiting = true;
    events.push({
      ms,
      label: "Caller",
      caption: prompts[name],
      jump: { start: "Start", question: "Interruption", resume: "Resume" }[
        name
      ],
    });
  }
  if (e.event === "audio" && Number.isInteger(e.problem))
    mix("voice-" + e.problem + ".wav", ms);
  if (heldPlayback(e))
    events.push({
      ms,
      label: "Local playback paused",
      detail: e.ms - gap("interrupt") + " ms from speech onset",
      caption: "Vox has paused the audio and pen while it listens.",
    });
  if (e.event === "cleared")
    events.push({
      ms,
      label: hold ? "Interruption confirmed" : "Playback stopped",
      detail: sec(e.ms - gap("interrupt")) + " after caller began",
      caption: "Vox stopped speaking. The current step stays on the sheet.",
    });
  if (partial && e === lastEvent) {
    events.push({
      ms,
      label: "Test stopped",
      detail: "Partial run",
      caption:
        "Vox returned a reply without adding the next step. The test ended before playing that reply.",
    });
    continue;
  }
  if (e.event === "frame") {
    const step = e.data.blueprint.operations[0];
    const delta = Math.round(e.render.ms);
    // Old captures have audio and timestamps but no native pen clock.
    // Keep the original audio including the earlier interruption intact.
    if (previous && step) {
      const stamp = (kind) =>
        log.find((v) => v.event === kind && v.problem === e.problem);
      const sound = stamp("audio"),
        buffer = stamp("buffered"),
        stop = stamp("played") ?? stamp("cleared");
      if (sound && buffer && stop) {
        for (let offset = 0; offset < stop.ms - sound.ms; offset += 80) {
          ink.push({
            ms: sound.ms - start + offset,
            data: {
              type: "ink",
              id: step.id,
              elapsed: offset,
              duration: buffer.data.duration_ms,
            },
          });
        }
        ink.push({
          ms: stop.ms - start,
          data: { type: "ink", id: step.id, done: true },
        });
      }
    }
    const at = ms + delta;
    const detail = e.data.resume
      ? (
          (log.find((v) => v.event === "audio" && v.problem === e.problem).ms -
            gap("speech_end", 2)) /
          1000
        ).toFixed(3) + " s after continue · same stroke"
      : step
        ? (previous ? "" : delta + " ms render · ") +
          (!last
            ? sec(e.ms + delta - gap("speech_end")) + " from request"
            : waiting
              ? sec(e.ms + delta - gap("speech_end", 2)) + " from continue"
              : sec(at - last) + " since previous line")
        : sec(e.ms - gap("speech_end", 1)) + " after question";
    if (step || e.data.resume) {
      last = at;
      waiting = false;
    }
    events.push({
      ms: at,
      detail,
      label: e.data.resume
        ? "Vox · Resuming line " + e.render.lines
        : step
          ? e.data.lesson
            ? "Problem " + e.data.lesson.exercise + " / " + e.data.lesson.total
            : "Vox · Teaching"
          : "Vox · Answering your question",
      exercise: e.data.lesson?.exercise,
      caption: e.data.reply,
      timing: { words: e.data.words, cues: e.data.cues },
      review: review[e.problem],
      step,
    });
  }
}
const wav = Buffer.alloc(44 + samples.byteLength);
wav.write("RIFF");
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(samples.byteLength, 40);
Buffer.from(samples.buffer).copy(wav, 44);
writeFileSync(join(dir, "call.wav"), wav);
const payload = JSON.stringify({
  previous,
  events,
  ink,
  track: "data:audio/wav;base64," + wav.toString("base64"),
}).replaceAll("<", "\\u003c");
const { output } = await build({
  configFile: false,
  logLevel: "error",
  publicDir: false,
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": resolve("src") } },
  build: {
    write: false,
    assetsInlineLimit: Infinity,
    cssCodeSplit: false,
    rollupOptions: {
      input: "tests/blueprint-tutor-replay.tsx",
      output: { inlineDynamicImports: true },
    },
  },
});
const js = output.find((file) => file.type === "chunk").code;
const css = output.find((file) => file.fileName.endsWith(".css")).source;
writeFileSync(
  join(dir, "live-tutor.html"),
  `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; media-src data:">
<title>Vox · Live tutor replay</title>
<script>${readFileSync(resolve("public/theme-init.js"), "utf8")}</script><style>${css}.bp-sheet-tools{display:none}</style>
</head><body><main id="fixture" style="height:100dvh"></main>
<script type="application/json" id="recording">${payload}</script>
<script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`,
);

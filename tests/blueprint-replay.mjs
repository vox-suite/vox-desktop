import { Buffer } from "node:buffer";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const dir = process.argv[2];
const events = JSON.parse(readFileSync(join(dir, "results.json"), "utf8"));
const start = events.find((e) => e.event === "speech_end").ms;
// Align the captured intro and first answer on the same
// clock as the incoming writing batches. Only the original run is timed.
const first = events.findLast(
  (e) => e.event === "clip" && e.problem === 1,
).data;
const end = Math.max(
  first.start + first.duration - start,
  events.findLast((e) => e.render).ms - start + 900,
);
const clips = events.filter(
  (e) => e.event === "clip" && e.problem !== 99 && e.data.start < start + end,
);
let track;
for (const { data } of clips) {
  if (!/^part-\d+-\d+\.wav$/.test(data.file)) throw Error("Invalid audio path");
  const wav = readFileSync(join(dir, data.file));
  if (wav.toString("ascii", 36, 40) !== "data" || wav.readUInt16LE(34) !== 16)
    throw Error("Expected PCM from the voice test");
  const stride = wav.readUInt32LE(28) / 1000;
  if (!track) {
    track = Buffer.alloc(44 + end * stride);
    wav.copy(track, 0, 0, 44);
    track.writeUInt32LE(track.length - 8, 4);
    track.writeUInt32LE(track.length - 44, 40);
  }
  wav.copy(track, 44 + stride * (data.start - start), 44);
}
const lesson = events
  .filter((e) => e.render)
  .map(({ problem, rows, ms }) => {
    const clip = events.findLast(
      (e) => e.event === "clip" && e.problem === problem,
    )?.data;
    if (!clip || !/^part-\d+-\d+\.wav$/.test(clip.file) || clip.duration < 1700)
      throw Error("Missing solution audio for " + problem);
    const revised = process.argv
      .slice(3)
      .find((arg) => arg.startsWith("--review=" + problem + ":"));
    const file = revised ? revised.split(":")[1] : clip.file;
    if (!new RegExp("^part-" + problem + "-[0-9]+[.]wav$").test(file))
      throw Error("Invalid recording name");
    return {
      ms: ms - start,
      revised: !!revised,
      note: process.argv
        .find((a) => a.startsWith("--note=" + problem + ":"))
        ?.split(":")
        .slice(1)
        .join(":"),
      problem,
      rows,
      audio:
        "data:audio/wav;base64," +
        readFileSync(
          join(dir, revised ? "review-" + problem : ".", file),
        ).toString("base64"),
    };
  });
if (!lesson.length) throw Error("No lesson");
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
      input: "tests/blueprint-replay.tsx",
      output: { inlineDynamicImports: true },
    },
  },
});
const js = output.find((file) => file.type === "chunk").code;
const css = output.find((file) => file.fileName.endsWith(".css")).source;
const html = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; media-src data:">
<title>Vox · Integration, step by step</title><style>${css}</style>
</head><body><main id="fixture" style="height:100dvh"></main>
<script type="application/json" id="lesson">${JSON.stringify({ parts: lesson, timed: "data:audio/wav;base64," + track.toString("base64") }).replaceAll("<", "\\u003c")}</script>
<script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
writeFileSync(join(dir, "lesson.html"), html);

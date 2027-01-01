import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { build, preview } from "vite";
import { webkit } from "@playwright/test";
const dir = process.env.VOX_TUTOR_DIR;
if (
  !dir ||
  !isAbsolute(dir) ||
  !process.argv.includes("--live") ||
  existsSync(join(dir, "results.json"))
)
  throw Error("Requires --live and a new absolute VOX_TUTOR_DIR");
const prompts = {
  start:
    "Teach me eight different integration problems step by step starting with the integral of x times e to the x using integration by parts.",
  question: "Can you explain why you chose that method?",
  resume: "Continue.",
};
writeFileSync(join(dir, "prompts.json"), JSON.stringify(prompts));
for (const [name, text] of Object.entries(prompts)) {
  const base = join(dir, name);
  execFileSync("say", [
    "-v",
    "Samantha",
    "-r",
    "170",
    "-o",
    base + ".aiff",
    text,
  ]);
  execFileSync("afconvert", [
    "-f",
    "WAVE",
    "-d",
    "LEI16@16000",
    "-c",
    "1",
    base + ".aiff",
    base + ".wav",
  ]);
}
const outDir = mkdtempSync(join(tmpdir(), "vox-tutor-"));
await build({
  logLevel: "error",
  publicDir: false,
  build: { outDir, rollupOptions: { input: "tests/blueprint-tutor.html" } },
});
const server = await preview({
  logLevel: "error",
  build: { outDir },
  preview: { host: "127.0.0.1", port: 0 },
});
const browser = await webkit.launch();
let child;
try {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 810 },
  });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(server.resolvedUrls.local[0] + "tests/blueprint-tutor.html");
  await page.getByRole("button", { name: "Live tutor" }).click();
  await page.waitForFunction(() => window.contexts.at(-1)?.tutor);
  const ctx = () => page.evaluate(() => window.contexts.at(-1));
  const args = [
    "test",
    "--locked",
    "-p",
    "vox-desktop",
    "--lib",
    "bridge_voice::lesson_test::tutor_test::live_tutor",
    "--",
    "--ignored",
    "--nocapture",
  ];
  child = spawn("cargo", args, { stdio: ["pipe", "pipe", "inherit"] });
  const done = new Promise((resolve) => child.on("close", resolve));
  child.stdin.on("error", (err) => console.error(err.message));
  child.stdin.write(JSON.stringify(await ctx()) + "\n");
  const entries = [];
  let lastPicture = -Infinity;
  let lastProgress = "";
  const captured = new Set();
  await page.screenshot({ path: join(dir, "empty.png") });
  for await (const line of createInterface({ input: child.stdout })) {
    if (!line.startsWith("LESSON ")) {
      console.log(line);
      continue;
    }
    const e = JSON.parse(line.slice(7));
    entries.push(e);
    if (e.event === "ink") {
      e.sample = await page.evaluate(async (packet) => {
        window.deliver(packet);
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const el = document.querySelector(
          '.bp-line[aria-current="true"] .bp-expression',
        );
        if (!el) return null;
        return {
          written: Number(el.dataset.written ?? 0),
          symbols: Number(el.dataset.symbols ?? 0),
          sync: el.dataset.sync,
          stroke: el
            .querySelector(".bp-pen path")
            ?.getAttribute("stroke-dashoffset"),
        };
      }, e.data);
      const part = e.sample;
      if (part && part.written > 0 && part.written < part.symbols)
        captured.add(e.problem);
      const progress = e.problem + "-" + part?.written;
      if (
        e.data.done ||
        e.data.held ||
        (e.ms - lastPicture >= 230 &&
          (progress !== lastProgress || e.ms - lastPicture >= 420))
      ) {
        e.picture = "ink-" + e.ms + ".jpg";
        await page.screenshot({
          type: "jpeg",
          quality: 90,
          path: join(dir, e.picture),
        });
        lastPicture = e.ms;
        lastProgress = progress;
      }
      continue;
    }
    console.log(
      e.ms,
      e.event,
      e.problem,
      e.event === "frame"
        ? [e.data.reply, e.data.tutor, e.data.lesson]
        : e.data,
    );
    if (e.event === "frame") {
      writeFileSync(
        join(dir, "results.json"),
        JSON.stringify(entries, null, 2),
      );
      const frame = e.data;
      e.render = await page.evaluate(async (packet) => {
        const now = performance.now();
        window.deliver(packet);
        const row = packet.blueprint.operations[0];
        for (let i = 0; i < 100; i++) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const context = window.contexts.at(-1);
          const target = document.querySelector(
            '.bp-line[aria-current="true"]',
          );
          const port = document
            .querySelector('[aria-label="Engineering sheet"]')
            ?.getBoundingClientRect();
          const rect = target?.getBoundingClientRect();
          const seen = row
            ? context?.selected === row.id &&
              target?.querySelector("h2")?.textContent === row.label &&
              (!row.math || target.querySelector(".katex")) &&
              rect.top < port.bottom &&
              rect.bottom > port.top
            : packet.resume
              ? context?.selected === packet.resume &&
                target?.querySelector(".bp-expression")
              : document.body.innerText.includes(packet.reply);
          if (seen) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            return { ms: performance.now() - now, lines: context.total };
          }
        }
        throw Error("Speech and visible step disagree");
      }, frame);
      console.log("visible", e.render);
      if (frame.blueprint.operations.length)
        child.stdin.write(JSON.stringify(await ctx()) + "\n");
      await page.screenshot({ path: join(dir, "step-" + e.problem + ".png") });
    }
    writeFileSync(join(dir, "results.json"), JSON.stringify(entries, null, 2));
  }
  if ((await done) !== 0 || !entries.some((e) => e.event === "done"))
    throw Error("Incomplete tutor test");
  const held = entries.find(
    (e) => e.event === "ink" && e.problem === 2 && e.data.held,
  );
  const paused = entries.find((e) => e.event === "ink" && e.data.interrupted);
  const replay = entries.find((e) => e.event === "frame" && e.data.resume);
  if (
    !held?.sample ||
    held.sample.written === 0 ||
    held.sample.written >= held.sample.symbols ||
    held.sample.written !== paused?.sample?.written ||
    held.sample.stroke !== paused?.sample?.stroke ||
    replay?.data.offset !== held.data.elapsed ||
    replay.data.resume !== held.data.id ||
    !entries.some((e) => e.event === "tail_verified")
  )
    throw Error("No verified mid-equation resume");
  console.log(
    "Preserved the paused stroke at",
    held.data.elapsed,
    "ms",
    held.sample,
  );
  const math = entries.filter(
    (e) =>
      e.event === "frame" &&
      e.data.blueprint.operations[0]?.math &&
      e.problem !== 2,
  );
  const aligned = new Set(
    entries
      .filter((e) => e.event === "ink" && e.sample?.sync === "words")
      .map((e) => e.problem),
  );
  console.log(
    "Word-aligned equations",
    aligned.size - 1,
    "including interrupted row",
  );
  const missing = math.filter((e) => !captured.has(e.problem));
  console.log(
    "Intermediate symbol counts verified",
    math.length - missing.length,
    "of",
    math.length,
    "uninterrupted equations",
  );
  if (!math.length || missing.length)
    throw Error(
      "Missing intermediate symbols in turns " + missing.map((e) => e.problem),
    );
} finally {
  if (child && child.exitCode === null) child.stdin.end();
  await browser.close();
  server.httpServer.close();
}

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { build, preview } from "vite";
import { webkit } from "@playwright/test";
import { typeset } from "../src/features/blueprint/document.ts";

function parse(text, p) {
  const rows = [];
  for (const line of text.trim().split("\n")) {
    const raw = line.trim().replace(/^\||\|$/g, "");
    if (!raw || raw.startsWith("```")) continue;
    const a = raw.indexOf("|"),
      b = raw.lastIndexOf("|");
    if (a < 1 || a === b) throw Error("Malformed row in problem " + p);
    const label = raw.slice(0, a).trim().replaceAll("**", "");
    const math = raw
      .slice(a + 1, b)
      .trim()
      .replace(/^\$+|\$+$/g, "")
      .replace(/^\\[([]|\\[)\]]$/g, "");
    typeset(math);
    rows.push({
      label: p + " · " + label,
      math,
      note: raw.slice(b + 1).trim(),
    });
  }
  return rows;
}
const dir = process.env.VOX_LESSON_DIR;
if (!dir || !process.argv.includes("--live"))
  throw Error("Requires --live and VOX_LESSON_DIR with a 16 kHz speech prompt");
const outDir = mkdtempSync(join(tmpdir(), "vox-lesson-"));
await build({
  logLevel: "error",
  publicDir: false,
  build: { outDir, rollupOptions: { input: "tests/blueprint-bench.html" } },
});
const server = await preview({
  logLevel: "error",
  build: { outDir },
  preview: { host: "127.0.0.1", port: 0 },
});
const browser = await webkit.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 820 },
  });
  await page.goto(server.resolvedUrls.local[0] + "tests/blueprint-bench.html");
  await page.locator(".bp-empty").waitFor();
  const args = [
    "test",
    "--locked",
    "-p",
    "vox-desktop",
    "--lib",
    "bridge_voice::lesson_test::live_lesson",
    "--",
    "--ignored",
    "--nocapture",
  ];
  const child = spawn("cargo", args, { stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise((resolve) => child.on("close", resolve));
  const entries = [];
  for await (const line of createInterface({ input: child.stdout })) {
    if (!line.startsWith("LESSON ")) {
      console.log(line);
      continue;
    }
    const e = JSON.parse(line.slice(7));
    console.log(
      e.ms,
      e.event,
      e.problem,
      e.event === "solution" ? e.data.length : e.data,
    );
    entries.push(e);
    if (e.event === "solution") {
      const start = performance.now();
      try {
        e.rows = parse(e.data, e.problem);
        e.render = await page.evaluate(
          ([p, rows]) => window.writeSolution(p, rows),
          [e.problem, e.rows],
        );
        e.render.wall = performance.now() - start;
        console.log(e.render);
      } catch (err) {
        console.error(err.message);
        e.error = err.message;
      }
    }
    writeFileSync(join(dir, "results.json"), JSON.stringify(entries, null, 2));
  }
  const status = await done;
  await page.screenshot({ path: join(dir, "last.png") });
  if (
    status !== 0 ||
    entries.some((e) => e.error) ||
    entries.filter((e) => e.render).length !== 8
  )
    throw Error("Incomplete live lesson");
} finally {
  await browser.close();
  server.httpServer.close();
}

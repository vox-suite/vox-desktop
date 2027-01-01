import { build, preview } from "vite";
import { chromium, webkit } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const outDir = await mkdtemp(join(tmpdir(), "blueprint-"));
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
const rows = [];
const quantile = (samples, p = 0.5) =>
  Number(
    samples
      .toSorted((a, b) => a - b)
      [Math.ceil(samples.length * p) - 1].toFixed(2),
  );
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1100, height: 820 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        server.resolvedUrls.local[0] + "tests/blueprint-bench.html",
      );
      await page.locator(".bp-empty").waitFor({ timeout: 8000 });
      for (const topic of ["integrals", "engine"]) {
        const run = (count) =>
          page.evaluate(
            ([topic, count]) => window.trial(topic, count),
            [topic, count],
          );
        await run(30);
        for (const count of [100, 500, 2048]) {
          const samples = [];
          for (let j = 0; j < 5; j++) samples.push(await run(count));
          const collect = (field) => samples.flatMap((s) => s[field]);
          const result = {
            browser: engine.name(),
            version: browser.version(),
            topic,
            count,
            create: quantile(collect("create")),
            show: quantile(collect("show")),
            jump: quantile(collect("jumps")),
            jump95: quantile(collect("jumps"), 0.95),
            edit: quantile(collect("edit")),
            frame95: quantile(collect("frames"), 0.95),
            blank: collect("blank").reduce((a, b) => a + b, 0),
            mounted: Math.max(...collect("mounted")),
            bytes: Math.max(...collect("bytes")),
          };
          console.log(JSON.stringify(result));
          rows.push({ result, samples });
          if (errors.length) throw Error(errors.join("\n"));
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  const output = process.argv[2] || join(outDir, "measurements.json");
  console.log("Measurements written to " + output);
  await writeFile(output, JSON.stringify(rows, null, 2));
  server.httpServer.close();
}

const {
  chromium,
  webkit,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const assert = require("node:assert/strict");
function wav(seconds) {
  const samples = seconds * 8000,
    buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF");
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24);
  buffer.writeUInt32LE(16000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    buffer.writeInt16LE(Math.floor(8000 * Math.sin(i / 8)), 44 + i * 2);
  return { name: "sample.wav", mimeType: "audio/wav", buffer };
}
(async () => {
  const browser = await (process.env.VOX_WEBKIT ? webkit : chromium).launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 740 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      "http://127.0.0.1:1432/tests/meetings-preview.html?background=1",
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const file = dialog.locator("input[type=file]");
    const consent = dialog.getByRole("checkbox");
    await page.evaluate(() => {
      window.calls = [];
      const port = window.meetingFixturePort.speechTools;
      const compare = port.compare;
      port.compare = (...args) => {
        window.calls.push([
          args[0],
          atob(args[1]).length,
          args[2],
          args.length,
        ]);
        return compare(...args);
      };
    });
    await button("Speech tools").click();
    await expect(dialog).toContainText("No voices saved");
    await dialog.getByLabel("Speaker name").fill("Alex");
    await file.setInputFiles(wav(10));
    await expect(button("Save voice")).toBeDisabled();
    await consent.check();
    await file.setInputFiles(wav(2));
    await expect(consent).not.toBeChecked();
    await consent.check();
    await button("Save voice").click();
    await expect(dialog.getByRole("alert")).toContainText("8–30 second");
    await file.setInputFiles(wav(10));
    await consent.check();
    await button("Save voice").click();
    await expect(button("Forget Alex")).toBeVisible();
    await expect(consent).not.toBeChecked();
    await page.keyboard.press("Escape");
    await button("Speech tools").click();
    await button("Forget Alex").click();
    await button("Confirm forget Alex").click();
    await expect(dialog).toContainText("No voices saved");
    await dialog.getByRole("tab", { name: "Benchmark" }).click();
    await file.setInputFiles(wav(10));
    await dialog
      .getByLabel("Reference transcript")
      .fill("The next step is review.");
    await expect(button("Compare transcripts")).toBeDisabled();
    assert.deepEqual(await page.evaluate(() => window.calls), []);
    await consent.check();
    await button("Compare transcripts").click();
    const result = dialog.getByRole("region", { name: "Benchmark results" });
    await expect(result).toContainText("20.0%");
    await expect(result).toContainText("$0.00053");
    await expect(result).toContainText("0.48 s");
    await expect(consent).toBeHidden();
    assert.deepEqual(await page.evaluate(() => window.calls), [
      ["fixture-user", 320000, true, 4],
    ]);
    for (const theme of ["light", "dark"]) {
      for (const accent of ["blue", "red", "orange"]) {
        await page.evaluate(
          ([theme, accent]) => {
            Object.assign(document.documentElement.dataset, { theme, accent });
          },
          [theme, accent],
        );
        for (const width of [375, 1100]) {
          await page.setViewportSize({ width, height: 720 });
          await expect
            .poll(() =>
              dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
            )
            .toBeLessThanOrEqual(1);
          if (process.env.VOX_REVIEW && accent === "blue")
            await dialog.screenshot({
              animations: "disabled",
              path: process.env.VOX_REVIEW + "/" + theme + width + ".png",
            });
        }
      }
    }
    await button("Review inputs or run again").click();
    await expect(consent).not.toBeChecked();
    await page.evaluate(() => {
      window.meetingFixturePort.speechTools.compare = async () => ({
        seconds: 10,
        whisper: { text: "Local", elapsed_ms: 1 },
        gemini: null,
      });
    });
    await consent.check();
    await button("Compare transcripts").click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Gemini did not return",
    );
    await button("Review inputs or run again").click();
    await page.evaluate(() => {
      const p = window.meetingFixturePort.speechTools;
      p.compare = (_owner, _audio, _consent, id) => {
        window.run = id;
        return new Promise(() => {});
      };
      p.cancel = async (id) => {
        window.cancelled = id;
      };
    });
    await consent.check();
    await button("Compare transcripts").click();
    await expect.poll(() => page.evaluate(() => !!window.run)).toBeTruthy();
    await page.keyboard.press("Escape");
    await expect
      .poll(() => page.evaluate(() => window.run === window.cancelled))
      .toBeTruthy();
    assert.deepEqual(errors, []);
    console.log(
      "PASS enrollment, forgetting, upload consent, WER, cost, partial results and layout",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

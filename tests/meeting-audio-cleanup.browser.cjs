const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 820 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      "http://127.0.0.1:1432/tests/meetings-preview.html?background=1",
    );
    await page.evaluate(() => {
      const m = window.meetingFixture.records.get(
        "00000000-0000-4000-8000-000000000001",
      );
      m.audio_cleanup_pending = true;
      m.audio_available = false;
      window.meetingFixture.failCleanup = true;
      window.recordingFixture.ready = false;
    });
    await page.getByRole("button", { name: /Product planning/ }).click();
    await page.getByRole("tab", { name: "Transcript", exact: true }).click();
    await expect(
      page.getByText("Transcript saved. Temporary audio cleanup is pending."),
    ).toBeVisible();
    await expect(page.getByText("I’ll bring a short proposal")).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: /retry audio cleanup|transcribe local audio/i,
      }),
    ).toHaveCount(0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS pending cleanup status and preserved transcript in the read-only meeting view",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

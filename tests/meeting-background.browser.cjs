const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const base = process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432";
    await page.goto(base + "/screenshots.html?screen=day");
    const header = page.getByRole("heading", { name: "Timeline", exact: true });
    await expect(header).toBeVisible();
    const top = (await header.boundingBox()).y;
    const start = () =>
      page.evaluate(async () => {
        const { meetingFixturePort } =
          await import("/src/screenshots/meetings.ts");
        await meetingFixturePort.recording.start("Sample meeting", true);
      });
    await start();
    const dot = page.locator('[data-recording-indicator="recording"]');
    await expect(dot).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Active meeting recording" }),
    ).toHaveCount(0);
    expect((await header.boundingBox()).y).toBe(top);
    // The preview fixes Settings to its own URL and resets the fixture on navigation.
    await page.goto(base + "/screenshots.html?screen=settings");
    await start();
    await expect(dot).toBeVisible();
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(dot).toHaveCount(0);
    console.log(
      "PASS stable Timeline, sidebar recording indicator and Stop in Settings",
    );
  } finally {
    await browser.close();
  }
})();

const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 820 },
      colorScheme: "dark",
    });
    await page.goto(
      (process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432") +
        "/screenshots.html?screen=meetings&transcriptionRetry=1",
    );
    await page.getByRole("button", { name: /Product planning/ }).click();
    const alert = page.locator(".meeting-detail-document").getByRole("alert");
    const dot = page.locator('[data-recording-indicator="error"]');
    await expect(alert).toContainText("502 Bad Gateway");
    await expect(alert).toContainText("Automatic retry at");
    const timer = alert.getByRole("timer");
    await expect(timer).toBeVisible();
    await expect(timer).not.toHaveText(await timer.innerText());
    await expect(page.getByText(/502 Bad Gateway/)).toHaveCount(1);
    await expect(dot).toBeVisible();
    await expect(page.getByText("Waiting for the transcript")).toBeVisible();
    await expect(page.getByText("Preparing your recap")).toHaveCount(0);
    for (const colorScheme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme });
      for (const accent of ["blue", "orange", "red"]) {
        await page.evaluate(
          (a) => (document.documentElement.dataset.accent = a),
          accent,
        );
        for (const width of [1440, 760]) {
          await page.setViewportSize({ width, height: 820 });
          await expect(alert).toBeVisible();
          await expect
            .poll(() =>
              alert.evaluate((el) => el.scrollWidth <= el.clientWidth),
            )
            .toBe(true);
          if (
            process.env.MEETING_PREVIEW &&
            accent === "blue" &&
            (width === 1440) === (colorScheme === "dark")
          )
            await page.screenshot({
              animations: "disabled",
              path: process.env.MEETING_PREVIEW + "/" + colorScheme + ".png",
            });
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 820 });
    await page.getByRole("tab", { name: "Transcript" }).click();
    await expect(
      page.locator(".meeting-transcript-source").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Back to meetings" }).click();
    await page.getByRole("button", { name: /Design review/ }).click();
    await expect(page.getByText(/502 Bad Gateway/)).toHaveCount(0);
    await expect(dot).toBeVisible();
    await page.getByRole("button", { name: "Back to meetings" }).click();
    await page.getByRole("button", { name: /Product planning/ }).click();
    await alert.getByRole("button", { name: "Retry now" }).click();
    await expect(dot).toHaveCount(0);
    await expect(alert).toHaveCount(0);
    console.log(
      "PASS inline meeting error, readable partial transcript, scoped retry and sidebar recovery",
    );
  } finally {
    await browser.close();
  }
})();

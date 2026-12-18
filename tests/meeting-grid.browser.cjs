const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 740 },
    });
    const base = process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432";
    await page.goto(base + "/tests/meetings-preview.html?background=1");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await expect(page.locator(".meeting-week")).toBeVisible();
    await page.evaluate(() => {
      const records = [...window.meetingFixture.records.values()];
      // UTC Saturday becomes Friday evening in the workspace.
      for (let i = 0; i < 3; i++)
        records[i].created_ms = Date.parse("2026-10-31T01:40:00Z") - i * 600000;
      window.dispatchEvent(new Event("focus"));
    });
    await expect(button("Sunday, November 1, 2026")).toBeVisible();
    const slot = page
      .locator(".meeting-week .meeting-grid-cell")
      .filter({ hasText: "Product planning" });
    await expect(slot.locator(".meeting-event")).toHaveCount(3);
    await expect(slot.locator("time")).toHaveText([
      "6:20 PM",
      "6:30 PM",
      "6:40 PM",
    ]);
    await button("Month").click();
    const friday = page
      .locator(".meeting-grid-cell")
      .filter({ has: button("Friday, October 30, 2026") });
    await friday.getByText("+1 more").click();
    await expect(page.locator(".meeting-list-item")).toHaveCount(3);
    await page.getByRole("button", { name: /Product planning/ }).click();
    await button("Back to meetings").click();
    await expect(page.locator(".meeting-list-item")).toHaveCount(3);
    await page.setViewportSize({ width: 390, height: 780 });
    for (const mode of ["Month", "Week", "Agenda"]) {
      await button(mode).click();
      await expect(button(mode)).toHaveAttribute("aria-pressed", "true");
      expect(
        await page
          .locator(".meeting-browser")
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    }
    console.log(
      "PASS calendar time zones, same-hour events, month overflow and narrow layouts",
    );
  } finally {
    await browser.close();
  }
})();

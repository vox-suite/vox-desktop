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
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(
      "http://127.0.0.1:1432/tests/meetings-preview.html?background=1",
    );
    const id = "00000000-0000-4000-8000-000000000001";
    await page.evaluate((id) => {
      window.meetingFixture.records.get(id).auto_summary = "pending";
    }, id);
    await page.getByRole("button", { name: /Product planning/ }).click();
    await expect(
      page
        .getByRole("status", { name: "" })
        .filter({ hasText: "Preparing your summary" }),
    ).toBeVisible();
    await page.evaluate((id) => window.meetingFixture.finishSummary(id), id);
    for (const heading of [
      "The takeaway",
      "What you own",
      "How you contributed",
      "How people responded",
      "Try next time",
    ]) {
      await expect(page.getByText(heading, { exact: true })).toBeVisible();
    }
    await expect(
      page.getByText("Alex Morgan · 0:12", { exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByText(/Other participants · 0:03/)).toBeVisible();
    await expect(page.getByText("Owner uncertain")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /generate|add to my tasks|dismiss/i }),
    ).toHaveCount(0);
    await page.screenshot({ path: "/tmp/vox-meeting-debrief-desktop.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.screenshot({ path: "/tmp/vox-meeting-debrief-mobile.png" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS background summary refresh, cited personal sections, and narrow layout",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

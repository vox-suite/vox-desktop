const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 780, height: 640 },
    });
    const url =
      (process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432") +
      "/tests/meetings-preview.html?tasks";
    await page.clock.setFixedTime(new Date("2029-01-12T12:00:00"));
    await page.goto(url);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
    const tab = (name) =>
      page
        .getByRole("tab", { name: new RegExp(name, "i") })
        .click({ timeout: 4000 });
    await expect(page.getByText(/Estimated/)).toBeVisible();
    await expect(page.getByText("Review ownership")).toBeVisible();
    const reads = await page.evaluate(() => {
      let count = 0;
      const record = () => count++;
      window.addEventListener("task-read", record);
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.removeEventListener("task-read", record);
      return count;
    });
    expect(reads).toBe(1);
    const search = page.getByRole("searchbox");
    await search.fill("nothing");
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await search.fill("");
    await click("Open meeting");
    await expect(page).toHaveURL(/#meeting$/);
    await page.getByRole("button", { name: /^Today,/ }).click();
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await click("All dates");
    await click("Confirm");
    await expect(page.getByText(/0 of 1 done/)).toBeVisible();
    await tab("List");
    await click("Mark done");
    await expect(page.getByText(/1 of 1 done/)).toBeVisible();
    await tab("Board");
    await click("Reopen");
    await click("New task");
    await page
      .getByPlaceholder("Send the project proposal")
      .fill("Review budget");
    await page.getByLabel("Deadline").fill("2029-01-12T09:30");
    await click("Add task");
    await expect(page.getByText("Review budget")).toBeVisible();
    await page.getByRole("button", { name: /^Overdue/ }).click();
    await tab("List");
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await expect(page.getByText("Review budget")).toBeVisible();
    await click("Mark done");
    await expect(page.getByText("Review budget")).toHaveCount(0);
    await page.getByRole("button", { name: /^Today,/ }).click();
    await expect(page.getByText("Review budget")).toBeVisible();
    await tab("Board");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 760 });
    await expect(page.locator(".task-entry").first()).toHaveCSS(
      "animation-name",
      "none",
    );
    await expect(page.getByRole("button", { name: /^Overdue/ })).toBeVisible();
    expect(
      await page
        .locator("[data-page-body]")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.reload();
    await click("Dismiss");
    await tab("Archive");
    await expect(page.getByText("Send the launch proposal")).toBeVisible();
    console.log("Task flows passed");
  } finally {
    await browser.close();
  }
})();

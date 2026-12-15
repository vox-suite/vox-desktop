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
    await page.goto(url);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
    const tab = (name) =>
      page
        .getByRole("tab", { name: new RegExp(name, "i") })
        .click({ timeout: 4000 });
    await expect(page.getByText(/Estimated/)).toBeVisible();
    await click("Open meeting");
    await expect(page).toHaveURL(/#meeting$/);
    await click("Confirm");
    await tab("Confirmed");
    await click("Mark done");
    await tab("Done");
    await click("Reopen");
    await click("New task");
    await page
      .getByPlaceholder("Send the project proposal")
      .fill("Review budget");
    await page.getByLabel("Deadline").fill("2030-05-01T09:30");
    await click("Add task");
    await expect(page.getByText("Review budget")).toBeVisible();
    await page.reload();
    await click("Dismiss");
    await tab("Dismissed");
    await expect(page.getByText("Send the launch proposal")).toBeVisible();
    console.log("Task flows passed");
  } finally {
    await browser.close();
  }
})();

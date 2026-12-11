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
    const open = (title) =>
      page.getByRole("button", { name: new RegExp(title) });
    await open("Product planning").click();
    await expect(
      page.getByRole("heading", { name: "Product planning" }),
    ).toBeVisible();
    const detail = page.getByRole("region", { name: "Meeting detail" });
    await expect(detail.getByRole("button")).toHaveCount(1);
    await expect(page.getByRole("tab")).toHaveCount(2);
    await expect(
      page.getByRole("button", {
        name: /new note|refresh meetings|check interrupted/i,
      }),
    ).toHaveCount(0);
    await page.getByRole("tab", { name: "Transcript" }).click();
    await expect(
      page.getByRole("heading", { name: "Alex Morgan" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Other participants" }),
    ).toBeVisible();
    await expect(page.getByText("I’ll bring a short proposal")).toBeVisible();
    await expect(page.getByText("Agreed. We should test")).toBeVisible();

    await detail.getByRole("button", { name: "Export", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Saved a text copy" }),
    ).toBeVisible();
    assert.equal(
      await page.evaluate(() => window.meetingFixture.exports.length),
      1,
    );

    const list = page.getByRole("navigation", { name: "Saved meetings" });
    await list.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect(open("Planning notes 22")).toBeAttached();

    await page.setViewportSize({ width: 390, height: 780 });
    await expect(
      detail.getByRole("button", { name: "Back to meetings" }),
    ).toBeVisible();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    await open("Design review").click();
    await expect(
      detail.getByRole("status").filter({ hasText: "may have gaps" }),
    ).toBeVisible();
    assert.deepEqual(errors, []);
    console.log(
      "PASS read-only meeting layout, private track labels, export, paging, and narrow navigation",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

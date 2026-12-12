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
    const turns = page
      .getByRole("list", { name: "Transcript timeline" })
      .getByRole("listitem");
    await expect(turns).toHaveCount(3);
    await expect(turns.nth(0)).toContainText("Alex Morgan");
    await expect(turns.nth(1)).toContainText("Other participants");
    await expect(turns.nth(1)).toContainText("Agreed. We should test");
    await expect(turns.nth(2)).toContainText("I’ll bring a short proposal");
    await expect(
      page.getByText("Turn order is approximate", { exact: false }),
    ).toBeVisible();
    const sources = page.getByRole("group", { name: "Transcript source" });
    await sources.getByRole("button", { name: "Alex Morgan" }).click();
    await expect(page.getByText("I’ll bring a short proposal")).toBeVisible();
    await expect(page.getByText("Agreed. We should test")).toHaveCount(0);
    await sources.getByRole("button", { name: "Other participants" }).click();
    await expect(page.getByText("Agreed. We should test")).toBeVisible();
    await expect(page.getByText("I’ll bring a short proposal")).toHaveCount(0);
    await sources.getByRole("button", { name: "All speech" }).click();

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
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    const id = await page.evaluate(() => window.meetingFixture.captureEnded());
    const huddle = open("Slack huddle");
    await expect(huddle).toContainText("Transcribing");
    await huddle.click();
    await expect(
      detail.getByText("Transcribing audio on this Mac.", { exact: false }),
    ).toBeVisible();
    await page.evaluate((id) => window.meetingFixture.finishCapture(id), id);
    await expect(
      detail.getByText("The team agreed to focus on reliable local recording", {
        exact: false,
      }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    await expect(huddle).toHaveCount(1);
    await expect(huddle).not.toContainText("Transcribing");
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

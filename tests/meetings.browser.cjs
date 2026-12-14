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
    await expect(
      detail.getByRole("button", { name: "Export", exact: true }),
    ).toBeVisible();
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
    await expect(turns.nth(0)).toContainText("Your microphone");
    await expect(turns.nth(1)).toContainText("Computer audio");
    await expect(turns.nth(1)).toContainText("Agreed. We should test");
    await expect(turns.nth(2)).toContainText("I’ll bring a short proposal");
    await expect(
      page.getByText("Turn order is approximate", { exact: false }),
    ).toBeVisible();
    const sources = page.getByRole("group", { name: "Transcript source" });
    await sources.getByRole("button", { name: "Your microphone" }).click();
    await expect(page.getByText("I’ll bring a short proposal")).toBeVisible();
    await expect(page.getByText("Agreed. We should test")).toHaveCount(0);
    await sources.getByRole("button", { name: "Computer audio" }).click();
    await expect(page.getByText("Agreed. We should test")).toBeVisible();
    await expect(page.getByText("I’ll bring a short proposal")).toHaveCount(0);
    await sources.getByRole("button", { name: "All speech" }).click();

    await page.evaluate(() =>
      window.meetingFixture.finishSummary(
        "00000000-0000-4000-8000-000000000001",
      ),
    );
    await page.getByRole("tab", { name: "Recap" }).click();
    const citation = detail
      .getByRole("button", { name: "Transcript evidence at 0:00", exact: true })
      .first();
    await citation.click();
    const evidence = page.getByRole("dialog", { name: "Transcript evidence" });
    await expect(evidence).toContainText(
      "Let’s keep the first release focused.",
    );
    await evidence
      .getByRole("button", { name: "Open transcript", exact: true })
      .click();
    await expect(page.getByRole("tab", { name: "Transcript" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(turns.first()).toBeFocused();
    const search = page.getByRole("searchbox", { name: "Search meetings" });
    await search.fill("planning notes 22");
    await expect(open("Planning notes 22")).toBeVisible();
    await expect(open("Design review")).toHaveCount(0);
    await search.fill("missing meeting");
    await expect(page.getByText("No matching meetings")).toBeVisible();
    await search.fill("");
    await expect(open("Design review")).toBeVisible();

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
      detail.getByRole("status").filter({ hasText: "Recording was interrupted" }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    const id = await page.evaluate(() => window.meetingFixture.captureEnded());
    const huddle = open("Slack huddle");
    await expect(huddle).toContainText("Transcribing");
    await huddle.click();
    await expect(
      detail.getByText("Transcribing the recording.", { exact: false }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    await page.evaluate((id) => window.meetingFixture.finishCapture(id), id);
    await page.getByRole("button", { name: "Open recap", exact: true }).click();
    await expect(
      detail.getByText("The team agreed to focus on reliable local recording", {
        exact: false,
      }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    await expect(huddle).toHaveCount(1);
    await expect(huddle).not.toContainText("Transcribing");
    await huddle.click();
    await detail.getByRole("button", { name: "Rename meeting" }).click();
    const rename = page.getByRole("dialog", { name: "Rename meeting" });
    await rename.getByLabel("Meeting title").fill("Support handoff");
    await rename.getByRole("button", { name: "Save title" }).click();
    await expect(
      detail.getByRole("heading", { name: "Support handoff" }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    await expect(open("Support handoff")).toBeVisible();

    const live = page.getByRole("region", { name: "Meeting recording status" });
    await expect(live.getByRole("status")).toHaveText("Not recording");
    await live
      .getByRole("button", { name: "Record meeting", exact: true })
      .click();
    const capture = page.getByRole("dialog", { name: "Record this meeting" });
    await expect(capture.getByLabel("Recording title")).toHaveValue("");
    await expect(
      capture.getByRole("button", { name: "Start local recording" }),
    ).toBeDisabled();
    await capture.getByRole("checkbox", { name: /Prepare a recap/ }).check();
    await capture
      .getByRole("button", { name: "Start recording with recap" })
      .click();
    await expect(live.getByRole("status")).toHaveText("Recording");
    await expect(live.getByLabel("Elapsed time")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Active meeting recording" }),
    ).toHaveCount(0);
    await expect(open("Untitled meeting")).toBeVisible();
    await expect(live).toContainText("Mic active");
    await expect(live).toContainText("Computer audio quiet");
    await live.getByRole("button", { name: "Stop recording" }).click();
    await expect(live.getByRole("status")).toHaveText("Not recording");
    assert.deepEqual(errors, []);
    console.log(
      "PASS recap evidence, transcript sources, search, export, paging, and narrow navigation",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

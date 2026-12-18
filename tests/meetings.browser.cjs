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
      `${process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432"}/tests/meetings-preview.html?background=1`,
    );
    const open = (title) =>
      page.getByRole("button", { name: new RegExp(title) });
    await page.getByRole("button", { name: "Ask Vox", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "Ask about past meetings" });
    await ask.getByRole("textbox").fill("Planning mein kya decide kiya?");
    await ask.getByRole("button", { name: "Ask Vox" }).click();
    await expect(
      ask.getByText("Pehle local recording pe focus karenge."),
    ).toBeVisible();
    await ask.getByRole("button", { name: /Product planning.*0:12/ }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.locator('[data-cited="true"]')).toContainText(
      "short proposal",
    );
    await page.getByRole("tab", { name: "Recap" }).click();
    await expect(
      page.getByRole("heading", { name: "Product planning" }),
    ).toBeVisible();
    const detail = page.getByRole("region", { name: "Meeting detail" });
    await page.evaluate(() => {
      const id = "00000000-0000-4000-8000-000000000001";
      const meeting = window.meetingFixture.records.get(id);
      meeting.revision++;
      meeting.title = "Product planning follow-up";
      window.dispatchEvent(
        new CustomEvent("meeting-fixture-live", {
          detail: { type: "meeting_changed", id },
        }),
      );
    });
    await expect(
      detail.getByRole("heading", { name: "Product planning follow-up" }),
    ).toBeVisible();
    await expect(page.locator(".meeting-browser")).toBeHidden();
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
    await expect(turns.nth(1)).toContainText("Priya");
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
    const recap = page.getByRole("tabpanel", { name: "Recap" });
    await expect(
      recap.getByRole("button", { name: /Transcript evidence/ }),
    ).toHaveCount(0);
    const questions = recap.locator('[data-section="questions"]');
    await expect(questions.getByRole("list")).toHaveCSS(
      "list-style-type",
      "disc",
    );
    await expect(questions.getByRole("listitem")).toHaveCount(2);
    const headingColor = await questions
      .getByRole("heading")
      .evaluate((heading) => getComputedStyle(heading).color);
    await expect(
      questions.getByText("Who will run the recording tests?"),
    ).not.toHaveCSS("color", headingColor);
    const citation = detail.getByRole("button", {
      name: "Transcript evidence at 0:12",
      exact: true,
    });
    await citation.click();
    const evidence = page.getByRole("dialog", { name: "Transcript evidence" });
    await expect(evidence).toContainText("I’ll bring a short proposal");
    await evidence
      .getByRole("button", { name: "Open transcript", exact: true })
      .click();
    await expect(page.getByRole("tab", { name: "Transcript" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(turns.last()).toBeFocused();
    const strip = page.getByRole("button", { name: /Jump to transcript/ });
    await page.getByRole("tab", { name: "Recap" }).click();
    await strip.focus();
    await strip.press("ArrowLeft");
    await expect(strip).toHaveAccessibleName(/Priya.*0:03/);
    await strip.press("Enter");
    await expect(turns.nth(1)).toBeFocused();
    const bounds = await strip.boundingBox();
    await strip.click({ position: { x: bounds.width * 0.22, y: 8 } });
    await expect(turns.first()).toBeFocused();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.getByText("Recap ready", { exact: true })).toHaveCount(0);
    await expect(
      detail.getByRole("button", { name: "Export", exact: true }),
    ).toHaveText("");
    await expect(
      open("Product planning follow-up").locator(".meeting-list-status"),
    ).toHaveCount(0);
    await detail.getByRole("button", { name: "Export", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Saved a text copy" }),
    ).toBeVisible();
    assert.equal(
      await page.evaluate(() => window.meetingFixture.exports.length),
      1,
    );

    const back = detail.getByRole("button", { name: "Back to meetings" });
    await back.click();
    await expect(page.locator(".meeting-week")).toBeVisible();
    await page.getByRole("button", { name: "Previous week" }).click();
    await expect(open("Product planning follow-up")).toHaveCount(0);
    await page.getByRole("button", { name: "Next week" }).click();
    await open("Product planning follow-up").click();
    await back.click();
    await page.getByRole("button", { name: "Month", exact: true }).click();
    await expect(page.locator(".meeting-month")).toBeVisible();
    await page
      .getByRole("button", { name: "Wednesday, October 28, 2026", exact: true })
      .click();
    const day = page.getByRole("button", {
      name: /October 28, 2026, 1 meeting/,
    });
    await expect(day).toHaveAttribute("data-selected-single", "true");
    await expect(open("Design review")).toHaveCount(0);
    await open("Product planning follow-up").click();
    await expect(page.locator(".meeting-browser")).toBeHidden();
    await back.click();
    await expect(day).toHaveAttribute("data-selected-single", "true");
    await expect(open("Design review")).toHaveCount(0);
    await page.getByRole("button", { name: "All meetings" }).click();
    await expect(open("Design review")).toBeVisible();
    await page.getByRole("button", { name: /next month/i }).click();
    await expect(page.getByText("No meetings in November 2026")).toBeVisible();
    await page.getByRole("button", { name: /previous month/i }).click();
    const search = page.getByRole("searchbox", { name: "Search meetings" });
    await search.fill("planning notes 22");
    await expect(open("Planning notes 22")).toBeVisible();
    await expect(open("Design review")).toHaveCount(0);
    await search.fill("missing meeting");
    await expect(page.getByText("No matching meetings")).toBeVisible();
    await search.fill("");
    await expect(open("Design review")).toBeVisible();

    const list = page.getByRole("navigation", { name: "Saved meetings" });
    await list.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect(open("Planning notes 22")).toBeAttached();

    await open("Planning notes 22").click();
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
    const calendarToggle = page.getByRole("button", { name: "Oct 2026" });
    await expect(day).toBeHidden();
    await calendarToggle.click();
    await day.click();
    await expect(day).toBeHidden();
    await expect(open("Design review")).toHaveCount(0);
    await page.getByRole("button", { name: "All meetings" }).click();
    await open("Design review").click();
    await expect(
      detail
        .getByRole("status")
        .filter({ hasText: "Recording was interrupted" }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    const id = await page.evaluate(() => window.meetingFixture.captureEnded());
    const huddle = open("Slack huddle");
    await expect(huddle).toContainText("Transcribing");
    await huddle.click();
    await expect(
      detail.getByText("Transcribing recording…", { exact: true }),
    ).toBeVisible();
    await detail.getByRole("tab", { name: "Transcript", exact: true }).click();
    await expect(
      detail.getByText("Transcribing recording…", { exact: true }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Back to meetings" }).click();
    await page.evaluate((id) => window.meetingFixture.finishCapture(id), id);
    await expect(huddle.locator(".meeting-list-status")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open recap" })).toHaveCount(
      0,
    );
    await huddle.click();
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

    const library = page.getByRole("region", { name: "Meeting library" });
    await expect(
      library.getByRole("region", { name: "Meeting recording status" }),
    ).toHaveCount(0);
    await expect(
      library.getByRole("button", { name: "Record meeting", exact: true }),
    ).toHaveCount(0);
    const recordingId = await page.evaluate(async () => {
      const { meetingFixturePort } = window;
      return (await meetingFixturePort.recording.start(undefined, true)).id;
    });
    await expect(
      page.getByRole("region", { name: "Active meeting recording" }),
    ).toHaveCount(0);
    await expect(open("Untitled meeting")).toContainText("Recording");
    await open("Untitled meeting").click();
    await page.getByRole("tab", { name: "Transcript" }).click();
    await expect(page.getByText(/30-second clip/)).toBeVisible();
    await page.evaluate(
      (id) =>
        window.meetingFixture.draft(id, "Kal payment API deploy karenge."),
      recordingId,
    );
    await expect(page.getByText(/Live draft/)).toBeVisible();
    await expect(
      page.getByText("Kal payment API deploy karenge."),
    ).toBeVisible();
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

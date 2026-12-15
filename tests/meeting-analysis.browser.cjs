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
    const id = "00000000-0000-4000-8000-000000000001";
    await page.evaluate((id) => {
      window.meetingFixture.records.get(id).auto_summary = "pending";
    }, id);
    await page.getByRole("button", { name: /Product planning/ }).click();
    await expect(
      page
        .getByRole("status", { name: "" })
        .filter({ hasText: "Preparing your recap" }),
    ).toBeVisible();
    await expect(page.getByText("Preparing recap…", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Transcript", exact: true }).click();
    await expect(page.getByText("Preparing recap…", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Recap", exact: true }).click();
    await page.evaluate(
      (id) =>
        window.meetingFixture.finishSummary(id, {
          schema_version: 2,
          brief_summary: {
            text: "The group agreed to focus on reliable recordings.",
            evidence_ids: [`${id}:mic:0`, `${id}:system:0`],
          },
          reaction_coverage: "supported",
          participant_reactions: [
            {
              your_contribution:
                "You proposed focusing the release on local recording.",
              your_turn_id: `${id}:mic:0`,
              participant_response:
                "A participant agreed and proposed testing three audio scenarios.",
              response_turn_ids: [`${id}:system:0`],
              reaction_type: "agreed",
              observed_outcome: null,
            },
          ],
          improvement_tips: [
            {
              focus: "follow_through",
              your_turn_id: `${id}:mic:0`,
              related_turn_ids: [`${id}:system:0`],
              suggestion: "Ask who can own the audio tests.",
              example_wording: "Who can run these three scenarios?",
              why_it_may_help:
                "An owner can turn the suggested scenarios into a test plan.",
            },
          ],
        }),
      id,
    );
    await expect(page.getByText("Preparing recap…", { exact: true })).toHaveCount(0);
    for (const heading of [
      "Brief summary",
      "How people responded",
      "Tips for next time",
      "Your commitments",
    ]) {
      await expect(
        page.getByRole("heading", { name: heading, exact: true }),
      ).toBeVisible();
    }
    const reactions = page.locator('[data-section="reactions"]');
    await expect(
      reactions.getByRole("heading", { name: "Agreed", exact: true }),
    ).toBeVisible();
    await expect(reactions).toContainText(
      "A participant agreed and proposed testing three audio scenarios.",
    );
    await expect(
      page.getByRole("tabpanel", { name: "Recap" })
        .getByRole("button", { name: /Transcript evidence/ }),
    ).toHaveCount(0);
    const evidence = page.getByRole("dialog", { name: "Transcript evidence" });
    await expect(
      page.getByText("Who can run these three scenarios?", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Transcript evidence at 0:12", exact: true })
      .click();
    await expect(evidence).toContainText("Your microphone · 0:12");
    await expect(evidence).toContainText("I’ll bring a short proposal");
    await evidence.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByText("Owner uncertain")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /generate|add to my tasks|dismiss/i }),
    ).toHaveCount(0);
    await page.evaluate((id)=>window.meetingFixture.finishSummary(id,{
      schema_version:3,
      summary:["context","decision","question","blocker"].map((kind,i)=>({kind,text:["We reviewed the recording flow.","The team agreed to test three audio setups.","Who will run the tests?","We need a second device before testing can start."][i],paragraph:i===2,evidence_ids:["a"]})),
      performance:[{kind:"strength",text:"You offered a concrete next step.",evidence_ids:["a"]}],
      participant_reactions:[],reaction_coverage:"insufficient_evidence",improvement_tips:[],personal_turn_ids:[]
    }),id);
    await expect(page.getByRole("heading",{name:"How did I perform?"})).toBeVisible();
    await expect(page.locator('[data-section="narrative"] p')).toHaveCount(2);
    await expect(page.locator('[data-section="questions"], [data-section="decisions"]')).toHaveCount(0);
    await expect(page.locator('[data-section="narrative"] svg')).toHaveCount(0);
    const colors=await page.locator('[data-kind]').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color));
    assert.equal(new Set(colors).size,4);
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
      "PASS background recap refresh, cited commitments, and narrow layout",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:1432/tests/meetings-preview.html");
    await page.evaluate(() => {
      const meeting = window.meetingFixture.records.get(
        "00000000-0000-4000-8000-000000000001",
      );
      meeting.audio_available = false;
      const [mic, remote] = meeting.tracks;
      for (const turn of mic.segments) turn.speaker = "Speaker 1";
      mic.segments.push({
        ...mic.segments[0],
        id: "other",
        speaker: "Sam",
        start_ms: 24000,
      });
      remote.segments[0].speaker = "Speaker 1";
    });
    await page
      .getByRole("button", { name: /Product planning/ })
      .first()
      .click();
    await page.getByRole("tab", { name: "Transcript" }).click();
    const edit = (name) =>
      page.getByRole("button", { name: "Rename speaker " + name, exact: true });
    await expect(edit("Speaker 1")).toHaveCount(3);
    await edit("Speaker 1").first().click();
    const dialog = page.getByRole("dialog", { name: "Rename speaker" });
    const input = dialog.getByLabel("Speaker name");
    const save = dialog.getByRole("button", { name: "Save name" });
    await input.fill("sam");
    await expect(save).toBeDisabled();
    await expect(dialog.getByRole("alert")).toContainText("already");
    await input.fill("Priya");
    await page.keyboard.press("Escape");
    await expect(edit("Speaker 1").first()).toBeFocused();
    await edit("Speaker 1").first().click();
    for (const theme of ["light", "dark"])
      for (const accent of ["red", "blue", "orange"]) {
        await page.evaluate(
          ([theme, accent]) => {
            document.documentElement.dataset.theme = theme;
            document.documentElement.dataset.accent = accent;
          },
          [theme, accent],
        );
        for (const width of [390, 1200]) {
          await page.setViewportSize({ width, height: 820 });
          await expect(save).toBeInViewport();
          expect(
            await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
          ).toBe(true);
        }
      }
    await input.fill(" Priya ");
    await save.click();
    await expect(edit("Priya")).toHaveCount(2);
    await expect(edit("Speaker 1")).toHaveCount(1);
    await edit("Speaker 1").click();
    await page.evaluate(() => {
      window.meetingFixture.records.get("00000000-0000-4000-8000-000000000001")
        .revision++;
    });
    await input.fill("Akash");
    await save.click();
    await expect(dialog.getByRole("alert")).toContainText("Couldn’t save");
    console.log(
      "PASS scoped speaker rename, validation, focus, layouts and stale edit",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

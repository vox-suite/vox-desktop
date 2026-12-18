const {
  chromium,
  webkit,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const engine = process.env.VOX_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 740 },
    });
    const base = process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432";
    await page.goto(base + "/tests/meetings-preview.html?background=1");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await expect(page.locator(".meeting-week")).toBeVisible();
    const toolbar = page.locator(".meeting-browser [data-page-header]");
    const controls = await Promise.all(
      [
        toolbar.locator(".vox-page-title"),

        toolbar.getByRole("searchbox"),
        button("Ask Vox"),
      ].map((item) => item.boundingBox()),
    );
    const centers = controls.map(({ y, height }) => y + height / 2);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
    expect(new Set(controls.slice(1).map((box) => box.height)).size).toBe(1);
    const card = page.locator(".meeting-week .meeting-event").first();
    await expect(card).toHaveCSS("backdrop-filter", /blur/);
    await expect(button("Ask Vox")).toHaveCSS("background-image", /gradient/);
    await expect(card).toHaveCSS("background-image", /gradient/);
    await expect(card).toHaveCSS("box-shadow", /inset/);
    if (engine === chromium) {
      const media = await page.context().newCDPSession(page);
      await media.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
      });
      await expect(card).toHaveCSS("backdrop-filter", "none");
      await expect(card).toHaveCSS("background-image", "none");
      await expect(button("Ask Vox")).toHaveCSS("background-image", "none");
      await media.send("Emulation.setEmulatedMedia", { features: [] });
      await media.detach();
    }
    await page.evaluate(() => {
      const records = [...window.meetingFixture.records.values()];
      // UTC Saturday becomes Friday evening in the workspace.
      for (let i = 0; i < 3; i++) {
        records[i].created_ms = Date.parse("2026-10-31T01:40:00Z") - i * 600000;
        records[i].mic_frames = 0;
        records[i].system_frames = [60, 30, 5][i] * 60 * 16000;
      }
      window.dispatchEvent(new Event("focus"));
    });
    await expect(button("Sunday, October 25, 2026")).toBeVisible();
    const slot = page
      .locator(".meeting-week .meeting-grid-cell")
      .filter({ hasText: "Product planning" });
    await expect(slot.locator(".meeting-event")).toHaveCount(3);
    await expect(slot.locator("time")).toHaveText([
      "6:20 PM – 6:25 PM",
      "6:30 PM – 7:00 PM",
      "6:40 PM – 7:40 PM",
    ]);
    const [short, half, full] = await slot
      .locator(".meeting-event")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON()),
      );
    expect(full.height).toBeCloseTo(half.height * 2, 0);
    expect(half.height).toBeCloseTo(60, 0);
    expect(full.top - half.top).toBeCloseTo(20, 0);
    expect(half.right).toBeLessThanOrEqual(full.left);
    expect(short.height).toBeGreaterThanOrEqual(19);
    expect(short.width).toBeGreaterThan(half.width);
    await page.getByRole("tab", { name: "Month" }).click();
    const friday = page
      .locator(".meeting-grid-cell")
      .filter({ has: button("Friday, October 30, 2026") });
    await friday.getByText("+1 more").click();
    const day = page.locator(".meeting-day");
    const dayCard = day.locator(".meeting-event").first();
    await expect(dayCard).toHaveCSS("background-image", /gradient/);
    await expect(dayCard).toHaveCSS("box-shadow", /inset/);
    await expect(day.locator(".meeting-grid-cell")).toHaveCount(1);
    await expect(day.locator("[data-hour]")).toHaveCount(24);
    await expect(day.locator(".meeting-event")).toHaveCount(3);
    await expect(day.locator('[data-size="short"] time')).toHaveCSS(
      "clip-path",
      "none",
    );
    if (process.env.SHOTS)
      await page.screenshot({
        path: process.env.SHOTS + "/day-calendar.png",
        animations: "disabled",
      });
    const calls = await day
      .locator(".meeting-event")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().toJSON()),
      );
    expect(calls[1].height).toBeCloseTo(60, 0);
    expect(calls[2].height).toBeCloseTo(120, 0);
    expect(calls[1].right).toBeLessThanOrEqual(calls[2].left);
    await day.getByRole("button", { name: /Product planning/ }).click();
    await button("Back to meetings").click();
    await expect(day.locator(".meeting-event")).toHaveCount(3);
    await page.getByRole("tab", { name: "Agenda" }).click();
    await expect(page.locator(".meeting-list-item").first()).toHaveCSS(
      "background-image",
      /gradient/,
    );
    await page.getByRole("tab", { name: "Day", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 780 });
    for (const mode of ["Day", "Month", "Week", "Agenda"]) {
      await page.getByRole("tab", { name: mode }).click();
      await expect(page.getByRole("tab", { name: mode })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(
        await page
          .locator(".meeting-browser")
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    }
    await page.getByRole("tab", { name: "Week" }).click();
    await page.evaluate(() => {
      const record = [...window.meetingFixture.records.values()][0];
      record.created_ms = Date.parse("2026-11-01T06:30:00Z");
      window.dispatchEvent(new Event("focus"));
    });
    const split = page
      .locator(".meeting-week .meeting-event")
      .filter({ hasText: "Product planning" });
    await expect(split).toHaveCount(1);
    expect((await split.boundingBox()).height).toBeCloseTo(60, 0);
    await page.getByTitle("Next", { exact: true }).click();
    await expect(button("Sunday, November 1, 2026")).toBeVisible();
    await expect(split).toHaveCount(1);
    for (const part of await split.all())
      expect((await part.boundingBox()).height).toBeCloseTo(60, 0);
    console.log(
      "PASS calendar time zones, same-hour events, month overflow and narrow layouts",
    );
  } finally {
    await browser.close();
  }
})();

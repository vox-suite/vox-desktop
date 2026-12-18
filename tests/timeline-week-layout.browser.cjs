const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const curve = page.locator(".timeline-curve path[stroke]");
    const extras = page.locator(".timeline-matrix-extra");
    for (const width of [1290, 810]) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto("http://127.0.0.1:1432/screenshots.html?screen=day");
      await expect(extras.first()).toBeVisible();
      const chart = await curve.evaluate((line) =>
        line.getBoundingClientRect().toJSON(),
      );
      const list = await page
        .locator(".timeline-day-heading")
        .first()
        .evaluate((el) => {
          const rect = el.getBoundingClientRect(),
            style = getComputedStyle(el);
          return {
            left: rect.left + parseFloat(style.paddingLeft),
            right: rect.right - parseFloat(style.paddingRight),
          };
        });
      expect(Math.abs(chart.x - list.left)).toBeLessThan(1);
      expect(Math.abs(chart.x + chart.width - list.right)).toBeLessThan(1);
      for (const extra of await extras.all()) {
        const offset = await extra.evaluate((el) => {
          const mid = (node) => {
            const box = node.getBoundingClientRect();
            return box.y + box.height / 2;
          };
          return (
            mid(el) -
            mid(el.parentElement.querySelector(".timeline-matrix-mark"))
          );
        });
        expect(Math.abs(offset)).toBeLessThan(1);
      }
    }
    for (const [screen, endpoint] of [
      ["day", "days"],
      ["filter", "query"],
    ]) {
      await page.addInitScript((endpoint) => {
        window.timelineReads = 0;
        window.addEventListener(
          "timeline-" + endpoint,
          () => window.timelineReads++,
        );
      }, endpoint);
      await page.goto(
        "http://127.0.0.1:1432/screenshots.html?screen=" + screen,
      );
      const reads = () => page.evaluate(() => window.timelineReads);
      await expect.poll(reads).toBeGreaterThan(0);
      const before = await reads();
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent("fixture-live", {
            detail: {
              type: "canvas_activity",
              from: "timeline",
              to: "database",
              operation: "storage.write",
            },
          }),
        ),
      );
      await expect.poll(reads).toBeGreaterThan(before);
    }
    console.log("PASS weekly graph edges and source overflow label alignment");
  } finally {
    await browser.close();
  }
})();

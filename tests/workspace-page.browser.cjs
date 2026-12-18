const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  const root = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    for (const [theme, width, accent] of [
      ["dark", 1250, "blue"],
      ["light", 1250, "orange"],
      ["dark", 740, "red"],
      ["light", 740, "blue"],
    ]) {
      await page.setViewportSize({ width, height: 780 });
      await page.emulateMedia({ colorScheme: theme });
      let reference;
      for (const [name, path] of [
        ["Tasks", "tests/meetings-preview.html?tasks"],
        ["Timeline", "screenshots.html?screen=day"],
        ["Meetings", "screenshots.html?screen=meetings"],
        ["Connections", "screenshots.html?screen=apps"],
      ]) {
        await page.goto(root + "/" + path);
        await page.evaluate(
          ([theme, accent]) =>
            Object.assign(document.documentElement.dataset, { theme, accent }),
          [theme, accent],
        );
        if (name === "Connections") {
          const button = page.locator(".setup-add-node");
          await expect(button).toBeVisible();
          await expect(button).toHaveCSS("background-image", /gradient/);
          const tab = page
            .locator(".setup-console-heading [data-slot=tabs-list]")
            .first();
          await expect(tab).toBeVisible();
          for (const key of ["backgroundImage", "boxShadow"])
            expect(
              await button.evaluate((el, k) => getComputedStyle(el)[k], key),
            ).toBe(await tab.evaluate((el, k) => getComputedStyle(el)[k], key));
        } else {
          const frame = page.locator('[data-workspace-page="' + name + '"]');
          await expect(frame).toBeVisible();
          const style = await frame.evaluate((el) => {
            const header = el.querySelector("[data-page-header]");
            const dates = el.querySelector("[data-workspace-dates]");
            const title = header.querySelector("h1");
            return {
              base: getComputedStyle(el).backgroundColor,
              bar: getComputedStyle(header).backgroundColor,
              glass: getComputedStyle(header).backgroundImage,
              inset: getComputedStyle(header).paddingLeft,
              dateInset: getComputedStyle(dates).marginLeft,
              font: getComputedStyle(title).fontSize,
              weight: getComputedStyle(title).fontWeight,
              height: header.offsetHeight,
              overflow: el.scrollWidth > el.clientWidth,
            };
          });
          expect(style.overflow).toBe(false);
          expect(style.glass).toContain("gradient");
          expect(style.inset).toBe(style.dateInset);
          if (width > 1000) {
            reference ??= style;
            expect(style).toEqual(reference);
          }
          if (name === "Timeline")
            await expect(page.locator(".timeline-matrix-frame")).toHaveCSS(
              "background-color",
              style.base,
            );
          if (name === "Meetings")
            await page.getByRole("tab", { name: "Day", exact: true }).click();
        }
        if (process.env.SHOTS)
          await page.screenshot({
            animations: "disabled",
            path: process.env.SHOTS + "/" + name + width + theme + ".png",
          });
      }
    }
    console.log("PASS shared page layout and Add node glass in both themes");
  } finally {
    await browser.close();
  }
})();

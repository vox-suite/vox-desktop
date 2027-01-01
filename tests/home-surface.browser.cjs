const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch({
    args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1250, height: 810 },
      timezoneId: "Asia/Kolkata",
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const base =
      (process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432") +
      "/screenshots.html?screen=briefing";
    const dock = page.getByRole("navigation", { name: "Home shortcuts" });
    await page.addInitScript(() => {
      if (location.search.includes("unfocused")) {
        document.hasFocus = () => false;
      }
      window.reads = [];
      window.addEventListener("widget-request", (e) =>
        window.reads.push(e.detail),
      );
    });
    await page.clock.install({ time: new Date("2026-12-16T16:25:00Z") });
    await page.goto(base + "&unfocused", {
      waitUntil: "domcontentloaded",
    });
    await expect(dock.getByText("1h 24m")).toBeVisible({ timeout: 15000 });
    await expect(dock.getByText("₹1,560.50")).toBeVisible();
    await page.clock.fastForward(3601000);
    expect(await page.evaluate(() => window.reads.length)).toBe(2);
    await page.goto(base + "&hold-spending", { waitUntil: "domcontentloaded" });
    await expect(dock.getByText("1h 24m")).toBeVisible({ timeout: 15000 });
    await expect(dock.getByText("Spent today")).toBeVisible();
    await expect(dock.getByText("Loading…")).toBeVisible();
    await page.evaluate((url) => {
      history.replaceState(null, "", url);
      window.dispatchEvent(new Event("release-spending"));
    }, base);
    await expect(dock.getByText("₹1,560.50")).toBeVisible({ timeout: 15000 });
    await expect(dock.getByText("1h 24m")).toBeVisible();
    const reads = () => page.evaluate(() => window.reads.length);
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent("fixture-live", {
          detail: {
            type: "canvas_activity",
            from: "meetings",
            to: "database",
            operation: "storage.write",
          },
        }),
      ),
    );
    await page.clock.fastForward(500);
    await expect.poll(reads).toBe(3);
    expect(await page.evaluate(() => window.reads.at(-1))).toMatchObject({
      spending: false,
      meetings: true,
    });
    await page.clock.fastForward(3601000);
    await expect.poll(reads).toBe(5);
    await page.clock.fastForward(310000);
    await expect.poll(reads).toBe(7);
    if (process.env.HOME_SHOTS)
      await expect(
        page.getByRole("group", { name: "Map controls" }),
      ).toBeVisible({ timeout: 30000 });
    await expect(dock.locator(".vox-glass-icon").first()).toHaveCSS(
      "background-image", /radial-gradient/,
    );
    for (const width of [1250, 700, 400]) {
      await page.setViewportSize({ width, height: 810 });
      await page.emulateMedia({
        colorScheme: width === 700 ? "light" : "dark",
      });
      const buttons = dock.getByRole("button");
      await expect(buttons).toHaveCount(2);
      await expect
        .poll(() =>
          buttons.evaluateAll(
            ([a, b]) =>
              a.offsetTop === b.offsetTop &&
              a.offsetLeft < b.offsetLeft &&
              [a, b].every((x) => x.scrollWidth <= x.clientWidth),
          ),
        )
        .toBe(true);
      if (process.env.HOME_SHOTS)
        await page.screenshot({
          path: process.env.HOME_SHOTS + "home-" + width + ".png",
        });
    }
    await page.setViewportSize({ width: 1250, height: 810 });
    await dock.getByText("Spent today").click();
    await expect(dock).toHaveCount(0);
    await page.goto(base + "&fail-meetings", { waitUntil: "domcontentloaded" });
    await expect(dock.getByText("Unavailable")).toBeVisible();
    await expect(dock.getByText("₹1,560.50")).toBeVisible();
    await page.goto(base + "&empty", { waitUntil: "domcontentloaded" });
    await expect(dock.getByText("Connect finance")).toBeVisible();
    const settings = base.replace("briefing", "settings");
    await page.goto(settings, { waitUntil: "domcontentloaded" });
    const home = page.getByRole("tab", { name: "Home" });
    await home.click();
    await expect(page.getByRole("switch", { name: "Actions" })).toHaveCount(0);
    if (process.env.HOME_SHOTS)
      await page.screenshot({ path: process.env.HOME_SHOTS + "settings.png" });
    await page.getByRole("switch", { name: "Spent today" }).click();
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await expect(dock.getByRole("button")).toHaveCount(1);
    await expect(dock.getByText("1h 24m")).toBeVisible();
    expect(await page.evaluate(() => window.reads[0].spending)).toBe(false);
    await page.goto(settings, { waitUntil: "domcontentloaded" });
    await home.click();
    await page.getByRole("switch", { name: "Meeting time today" }).click();
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await expect(page.locator(".home-clock")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Activity|Actions)$/ })).toHaveCount(0);
    await expect(dock).toHaveCount(0);
    expect(await reads()).toBe(0);
    expect(errors).toEqual([]);
    console.log(
      "PASS Home totals, live updates, hourly refresh, midnight, layout and preferences",
    );
  } finally {
    await browser.close();
  }
})();

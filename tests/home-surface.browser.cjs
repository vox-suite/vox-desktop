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
    for (const layout of ["lead", "stack", "row"]) {
      await page.goto(base + "&layout=" + layout);
      await expect(dock).toHaveAttribute("data-layout", layout);
      await expect(dock.getByRole("button")).toHaveCount(3);
      await expect(dock.getByText("Weekly design review")).toBeVisible();
      await expect(dock.getByText("1h 24m")).toBeVisible();
      await expect(dock.getByRole("img")).toHaveAccessibleName(
        /Events per four hours/,
      );
      for (const [width, mode, accent] of [
        [1250, "dark", "blue"],
        [1050, "light", "orange"],
        [700, "dark", "red"],
        [640, "light", "blue"],
        [1250, "dark", "orange"],
        [1250, "light", "red"],
      ]) {
        await page.setViewportSize({ width, height: 810 });
        await page.emulateMedia({ colorScheme: mode });
        await page.evaluate(
          (a) => (document.documentElement.dataset.accent = a),
          accent,
        );
        await expect
          .poll(() =>
            dock.evaluate((el) =>
              [el, ...el.querySelectorAll("button")].every(
                (n) => n.scrollWidth <= n.clientWidth + 1,
              ),
            ),
          )
          .toBe(true);
        if (process.env.HOME_SHOTS && accent === "blue") {
          await expect(
            page.getByRole("group", { name: "Map controls" }),
          ).toBeVisible({ timeout: 30000 });
          await page.screenshot({
            path:
              process.env.HOME_SHOTS + "/Home-" + layout + "-" + mode + ".png",
            animations: "disabled",
          });
        }
      }
    }
    await dock.getByText("18 plays").click();
    await expect(dock).toHaveCount(0);
    await expect(page.getByText(/Spotify · .*Asia/)).toBeVisible();
    await page.goto(base + "&empty");
    await expect(dock.getByText("Connections")).toBeVisible();
    await page.goto(base + "&layout=invalid");
    await expect(dock.getByText("Timeline")).toBeVisible();
    await page.clock.install({ time: new Date("2026-12-16T03:00:00Z") });
    await page.goto(base);
    const first = dock.getByRole("button").first();
    await expect(first).toContainText("Weekly design review");
    const initial = await first.getAttribute("title");
    await page.clock.fastForward(2 * 3600000);
    await expect(first).toHaveAttribute("title", initial);
    await page.clock.fastForward(3601000);
    await expect(first).not.toHaveAttribute("title", initial);
    await expect(first).toHaveAttribute("title", /Selected by Vox/);
    expect(errors).toEqual([]);
    console.log(
      "PASS generated layouts, responsive sizes, navigation, empty and invalid plans",
    );
  } finally {
    await browser.close();
  }
})();

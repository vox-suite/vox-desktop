const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1250, height: 780 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/screenshots.html?screen=meetings");
    const selected = page.locator('.meeting-list-item[aria-current="true"]');
    await expect(selected).toBeVisible();
    const themeButton = page.getByRole("button", { name: /Change theme/ });
    const accentButton = page.getByRole("button", { name: /Accent color,/ });
    const logo = page.locator('[data-sidebar="header"] [data-vox-logo-state]');
    const video = logo.locator("video");
    await expect(video).toHaveCount(1);
    await expect
      .poll(() => video.evaluate((el) => el.currentTime))
      .toBeGreaterThan(0);
    const orb = page.locator('button[aria-label="Talk to Vox"] .voice-orb');
    await expect(orb).toHaveAttribute("data-phase", "idle");
    await expect(orb.locator("video,canvas")).toHaveCount(0);
    const motion = () =>
      orb.evaluate((el) =>
        el
          .getAnimations({ subtree: true })
          .filter((a) =>
            ["voice-columns", "voice-rows"].includes(a.animationName),
          )
          .map((a) => a.playState),
      );
    await expect.poll(motion).toEqual(["running", "running"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(motion).toEqual([]);
    await expect.poll(() => video.evaluate((el) => el.paused)).toBe(true);
    for (const theme of ["light", "dark"]) {
      await themeButton.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme-pref",
        theme,
      );
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      let neutralPalette;
      for (const accent of ["Blue", "Red", "Orange"]) {
        await accentButton.click();
        const dialog = page.getByRole("dialog", {
          name: "Choose accent color",
        });
        await dialog.getByText(accent, { exact: true }).click();
        await expect(dialog.getByRole("radio", { name: accent })).toBeChecked();
        await page.keyboard.press("Escape");
        await expect(accentButton).toHaveAccessibleName(
          "Accent color, " + accent,
        );
        const texture = await orb
          .locator(".voice-orb-core")
          .evaluate((el) => getComputedStyle(el, "::before").backgroundImage);
        expect(texture).toContain("voice-" + accent.toLowerCase() + ".webp");
        const palette = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          return [
            "background",
            "surface",
            "surface-raised",
            "surface-accent",
            "panel",
            "sidebar",
            "modal",
            "border",
            "border-strong",
            "text",
            "text-muted",
            "text-dim",
          ].map((role) => style.getPropertyValue("--vox-" + role).trim());
        });
        neutralPalette ??= palette;
        expect(palette).toEqual(neutralPalette);
        const ratios = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const ctx = document.createElement("canvas").getContext("2d");
          function luminance(role) {
            ctx.fillStyle = style.getPropertyValue(role).trim();
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(
              (n) => {
                const v = n / 255;
                return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
              },
            );
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          }
          return [
            ["--primary-foreground", "--primary"],
            ["--primary-foreground", "--vox-primary-hover"],
            ["--vox-action", "--vox-selected"],
            ["--muted-foreground", "--sidebar"],
            ...[
              "--vox-reading",
              "--vox-success",
              "--vox-info",
              "--vox-warning",
              "--muted-foreground",
            ].map((role) => [role, "--vox-surface"]),
          ].map(([fg, bg]) => {
            const a = luminance(fg),
              b = luminance(bg);
            return [fg, bg, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)];
          });
        });
        for (const [fg, bg, ratio] of ratios)
          expect(
            ratio,
            theme + " " + accent + " " + fg + " on " + bg,
          ).toBeGreaterThanOrEqual(4.5);
      }
    }
    await page.reload();
    await expect(accentButton).toHaveAccessibleName("Accent color, Orange");
    await expect(page.locator("html")).toHaveAttribute("data-accent", "orange");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect
      .poll(() => video.evaluate((el) => el.currentTime))
      .toBeGreaterThan(0);
    await expect.poll(motion).toEqual(["running", "running"]);
    const sidebar = page.locator('[data-slot="sidebar-container"]');
    await expect(
      sidebar.getByRole("button", { name: "Settings", exact: true }),
    ).toBeVisible();
    await page.goto(url + "/screenshots.html?screen=apps");
    const viewport = page.locator(".setup-graph .react-flow__viewport");
    const scale = () =>
      viewport.evaluate(
        (el) => new DOMMatrix(getComputedStyle(el).transform).a,
      );
    await expect(
      page.getByRole("button", { name: "Fit all nodes" }),
    ).toBeVisible();
    await expect.poll(scale).toBeLessThan(1);
    const initial = await scale();
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect.poll(scale).toBeGreaterThan(initial);
    await page.getByRole("button", { name: "Fit all nodes" }).click();
    await expect.poll(scale).toBeCloseTo(initial, 3);
    await page.setViewportSize({ width: 760, height: 600 });
    await page.getByRole("button", { name: "Zoom out", exact: true }).click();
    await page.getByRole("button", { name: "Fit all nodes" }).click();
    await expect(
      page.getByRole("button", { name: "Add node" }),
    ).toBeInViewport();
    expect(errors).toEqual([]);
    console.log("PASS desktop contrast, navigation and graph controls");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

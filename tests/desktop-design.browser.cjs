const { chromium, expect } = require("@playwright/test");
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
    await expect(
      page.getByRole("region", { name: "Meeting calendar" }),
    ).toBeVisible();
    await expect(page.locator(".meeting-event").first()).toBeVisible();
    const version = page
      .locator('[data-sidebar="header"]')
      .getByText("v" + require("../package.json").version, { exact: true });
    await expect(version).toBeVisible();
    await page.getByRole("button", { name: "Ask Vox", exact: true }).click();
    const dialog = page.locator('[data-slot="dialog-content"]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS("backdrop-filter", /blur/);
    await expect(dialog).toHaveCSS("background-color", /0\.86/);
    const media = await page.context().newCDPSession(page);
    await media.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
    });
    await expect(dialog).toHaveCSS("backdrop-filter", "none");
    await expect(dialog).toHaveCSS("background-image", "none");
    await media.send("Emulation.setEmulatedMedia", { features: [] });
    await media.detach();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    const themeButton = page.getByRole("button", { name: /Change theme/ });
    await expect(
      page.getByRole("button", { name: /Accent color,/ }),
    ).toHaveCount(0);
    const logo = page.locator('[data-sidebar="header"] [data-vox-logo-state]');
    const video = logo.locator("video");
    await expect(video).toHaveCount(1);
    await expect
      .poll(() => video.evaluate((el) => el.currentTime))
      .toBeGreaterThan(0);
    const talk = page.getByRole("button", { name: "Talk to Vox", exact: true });
    await expect(talk.locator("svg")).toBeVisible();
    await expect(talk.locator(".voice-orb,video,canvas")).toHaveCount(0);
    const toggle = page.getByRole("button", {
      name: "Toggle Sidebar",
      exact: true,
    });
    const footer = page.locator('[data-slot="sidebar-footer"]');
    const connections = footer.getByRole("button", {
      name: "Connections",
      exact: true,
    });
    const settings = footer.getByRole("button", {
      name: "Settings",
      exact: true,
    });
    await expect(
      page.locator('[data-slot="sidebar-content"]').getByText("Connections"),
    ).toHaveCount(0);
    await expect(settings).toBeVisible();
    await expect(connections).toBeInViewport();
    await settings.focus();
    await page.keyboard.press("Tab");
    await expect(connections).toBeFocused();
    await toggle.click();
    await expect(talk.locator("svg")).toBeInViewport();
    await expect(connections).toBeInViewport();
    await connections.click();
    await expect(connections).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByRole("button", { name: "Open Vox chat" }),
    ).toBeVisible();
    await toggle.click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => video.evaluate((el) => el.paused)).toBe(true);
    await page.goto(url + "/screenshots.html?screen=settings");
    const picker = page.getByRole("group", { name: "Accent color" });
    await expect(picker).toBeVisible();
    for (const theme of ["light", "dark"]) {
      await themeButton.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme-pref",
        theme,
      );
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator('[data-slot="sidebar-inner"]')).toHaveCSS(
        "background-image",
        /radial-gradient\(98% 32%/,
      );
      let neutralPalette;
      for (const accent of ["Blue", "Red", "Orange"]) {
        await picker.getByText(accent, { exact: true }).click();
        await expect(picker.getByRole("radio", { name: accent })).toBeChecked();
        await expect(talk.locator(".voice-orb,video,canvas")).toHaveCount(0);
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
    await expect(picker.getByRole("radio", { name: "Orange" })).toBeChecked();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "orange");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect
      .poll(() => video.evaluate((el) => el.currentTime))
      .toBeGreaterThan(0);
    await expect(talk.locator("svg")).toBeVisible();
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

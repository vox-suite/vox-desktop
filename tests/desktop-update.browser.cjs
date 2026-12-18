const {
  webkit,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";

(async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.clock.install();
    await page.goto(url + "/screenshots.html?screen=settings");
    const panel = page.getByRole("region", { name: "Software updates" });
    const button = (name) => panel.getByRole("button", { name });
    await expect(panel).toContainText("Vox is up to date.");
    await page.evaluate(() => {
      const api = window.__TAURI_INTERNALS__;
      const invoke = api.invoke;
      window.updater = {
        version: "9.9.8",
        attempts: 0,
        installs: 0,
        restarts: 0,
        busy: true,
      };
      api.invoke = async (cmd, args) => {
        const u = window.updater;
        switch (cmd) {
          case "plugin:updater|check":
            return { version: u.version, rid: 42 };
          case "plugin:updater|download":
            if (++u.attempts === 1) throw Error("invalid signature");
            args.onEvent.onmessage({
              event: "Started",
              data: { contentLength: 200 },
            });
            args.onEvent.onmessage({
              event: "Progress",
              data: { chunkLength: 50 },
            });
            return new Promise((resolve) => {
              u.finish = () => resolve(43);
            });
          case "meeting_recorder_busy":
            return u.busy;
          case "plugin:updater|install":
            u.installs++;
            u.busy = true;
            return;
          case "plugin:process|restart":
            u.restarts++;
            return;
          default:
            return invoke(cmd, args);
        }
      };
    });
    const notice = page.getByRole("button", { name: /Vox 9.9.\d update/ });
    const menu = (name) => page.getByRole("menuitem", { name, exact: true });
    await page.clock.fastForward(3600100);
    await expect(panel).toContainText("9.9.8 is available");
    expect(await page.evaluate(() => window.updater.attempts)).toBe(0);
    const settings = page
      .locator('[data-sidebar="menu-button"]')
      .filter({ hasText: /^Settings$/ });
    const toggle = page.locator('[data-sidebar="trigger"]');
    await expect(notice).toHaveCSS("background-image", /gradient/);
    await expect(notice).toHaveCSS("box-shadow", /inset/);
    for (const size of ["36px", "32px"]) {
      await expect(settings).toHaveCSS("height", size);
      await expect(notice).toHaveCSS("height", size);
      await expect(notice).toHaveCSS("width", size);
      await toggle.click();
    }
    await expect(notice).toHaveCSS("height", "36px");
    await notice.click();
    if (process.env.SHOTS) {
      for (const [width, theme] of [
        [1280, "dark"],
        [1280, "light"],
        [740, "dark"],
        [740, "light"],
      ]) {
        await page.setViewportSize({ width, height: 760 });
        await page.evaluate(
          (t) => (document.documentElement.dataset.theme = t),
          theme,
        );
        await page.screenshot({
          path: process.env.SHOTS + "/update-menu-" + theme + width + ".png",
          animations: "disabled",
        });
      }
      await page.setViewportSize({ width: 1280, height: 760 });
    }
    await menu("Ignore").click();
    await expect(notice).toHaveCount(0);
    await page.clock.fastForward(3600100);
    await expect(notice).toHaveCount(0);
    await expect(button("Download")).toBeEnabled();
    expect(await page.evaluate(() => window.updater.attempts)).toBe(0);
    await page.evaluate(() => {
      window.updater.version = "9.9.9";
    });
    await page.clock.fastForward(3600100);
    await notice.click();
    await menu("Download").click();
    await expect(page.getByRole("menu")).toContainText(
      "Couldn't download or verify",
    );
    await page.keyboard.press("Escape");
    await button("Download").click();
    await expect(panel).toContainText("25%");
    await expect(button("Download")).toBeDisabled();
    await page.evaluate(() => window.updater.finish());
    await expect(panel).toContainText("9.9.9 is ready");
    await notice.click();
    await menu("Later").click();
    await button("Restart to update").click();
    await expect(panel).toContainText("Wait for recording");
    const counts = () =>
      page.evaluate(() => [window.updater.installs, window.updater.restarts]);
    expect(await counts()).toEqual([0, 0]);
    await page.evaluate(() => {
      window.updater.busy = false;
    });
    await button("Restart to update").click();
    await expect.poll(counts).toEqual([1, 0]);
    await expect(panel).toContainText("Wait for recording");
    await page.evaluate(() => {
      window.updater.busy = false;
    });
    await button("Restart to update").click();
    await expect.poll(counts).toEqual([1, 1]);
    console.log(
      "PASS WebKit update retry, progress, dismissal and recorder checks",
    );
  } finally {
    await browser.close();
  }
})();

const {
  webkit,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";

(async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.isTauri = true;
    });
    await page.clock.install();
    await page.goto(url + "/screenshots.html?screen=settings");
    const panel = page.getByRole("region", { name: "Software updates" });
    const button = (name) => panel.getByRole("button", { name });
    await expect(panel).toContainText("Vox is up to date.");
    await expect(panel).toContainText("Vox Desktop · v1.2.3-rc.4");
    await expect(page.locator('[data-sidebar="header"]')).toContainText(
      "v1.2.3-rc.4",
    );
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
    const notice = page.getByRole("button", {
      name: "Restart to update Vox to 9.9.8",
    });
    await page.clock.fastForward(3600100);
    await expect(panel).toContainText("Couldn't download or verify");
    await expect(notice).toHaveCount(0);
    await expect(button("Ignore")).toHaveCount(0);
    await page.clock.fastForward(3600100);
    await expect(panel).toContainText("25%");
    await expect(notice).toHaveCount(0);
    await page.evaluate(() => window.updater.finish());
    await expect(panel).toContainText("9.9.8 is ready");
    await page.clock.fastForward(3600100);
    await expect(notice).toBeEnabled();
    expect(await page.evaluate(() => window.updater.attempts)).toBe(2);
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
          path: process.env.SHOTS + "/update-ready-" + theme + width + ".png",
          animations: "disabled",
        });
      }
      await page.setViewportSize({ width: 1280, height: 760 });
    }
    await notice.click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(panel).toContainText("Wait for recording");
    const counts = () =>
      page.evaluate(() => [window.updater.installs, window.updater.restarts]);
    expect(await counts()).toEqual([0, 0]);
    await page.evaluate(() => {
      window.updater.busy = false;
    });
    await notice.click();
    await expect.poll(counts).toEqual([1, 0]);
    await expect(panel).toContainText("Wait for recording");
    await page.evaluate(() => {
      window.updater.busy = false;
    });
    await notice.click();
    await expect.poll(counts).toEqual([1, 1]);
    console.log(
      "PASS WebKit auto-download, retry, progress, one-click restart and recorder checks",
    );
  } finally {
    await browser.close();
  }
})();

const {
  webkit,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";

(async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url + "/screenshots.html?screen=settings");
    const panel = page.getByRole("region", { name: "Software updates" });
    const button = (name) => panel.getByRole("button", { name });
    await expect(panel).toContainText("Vox is up to date.");
    await page.evaluate(() => {
      const api = window.__TAURI_INTERNALS__;
      const invoke = api.invoke;
      window.updater = { attempts: 0, installs: 0, restarts: 0, busy: true };
      api.invoke = async (cmd, args) => {
        const u = window.updater;
        switch (cmd) {
          case "plugin:updater|check":
            return { version: "9.9.9", rid: 42 };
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
    await button("Check for updates").click();
    await expect(panel).toContainText("Couldn't download or verify");
    await button("Check for updates").click();
    await expect(panel).toContainText("25%");
    await expect(button("Check for updates")).toBeDisabled();
    await page.evaluate(() => window.updater.finish());
    await expect(panel).toContainText("9.9.9 is ready");
    await page.getByRole("button", { name: "Later", exact: true }).click();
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

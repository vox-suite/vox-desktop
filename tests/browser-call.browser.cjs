const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const fs = require("node:fs");
const script = fs.readFileSync("extensions/meet/browser-call.js", "utf8");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // Synthetic calls only. No connection to a meeting provider or microphone.
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<body></body>" }),
    );
    await page.addInitScript(() => {
      window.chrome ??= {};
      window.chrome.runtime = {
        id: "fixture",
        sendMessage: async (frame) => {
          window.last = frame;
        },
      };
    });
    const state = () => page.evaluate(() => window.last);
    const expectState = async (muted, joined = true) =>
      expect.poll(state).toEqual({ joined, muted, speaker: null });
    await page.goto("https://app.zoom.us/wc/123/join");
    await page.setContent(
      '<button class="join-audio-container__btn" aria-label="mute my microphone">Mute</button>',
    );
    await page.addScriptTag({ content: script });
    expect(await state()).toBeUndefined();
    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="footer__leave-btn-container"><button aria-label="Leave"></button></div>',
      ),
    );
    await expectState(false);
    await page
      .locator(".join-audio-container__btn")
      .evaluate((el) => el.setAttribute("aria-label", "unmute my microphone"));
    await expectState(true);
    await page
      .locator(".join-audio-container__btn")
      .evaluate((el) => el.remove());
    await expectState(null);
    await page
      .locator(".footer__leave-btn-container")
      .evaluate((el) => el.remove());
    await expectState(null, false);
    await page.goto("https://calls.example.test/");
    await page.setContent(
      '<button aria-label="Hang up"></button><button id="mic" aria-label="Mute microphone"></button>',
    );
    await page.addScriptTag({ content: script });
    await page.waitForTimeout(650);
    expect(await state()).toBeUndefined();
    await page
      .context()
      .grantPermissions(["microphone"], {
        origin: "https://calls.example.test",
      });
    await expectState(false);
    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<button aria-label="Unmute microphone"></button>',
      ),
    );
    await expectState(null);
    await page.locator("#mic").evaluate((el) => el.remove());
    await expectState(true);
    await page.context().clearPermissions();
    await expectState(null, false);
    console.log(
      "PASS Zoom prejoin, live mic, mute, missing controls, exit, generic site permission and conflicting controls",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

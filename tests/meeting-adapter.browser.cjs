const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<button aria-label="Leave call"></button><button aria-label="Turn off microphone (⌘ + d)"></button><div data-participant-id="1"><span aria-label="Priya is speaking"></span></div>`,
    );
    await page.evaluate(() => {
      window.chrome ??= {};
      window.chrome.runtime = {
        id: "fixture",
        sendMessage: async (frame) => {
          window.frame = frame;
        },
      };
    });
    await page.addScriptTag({ path: "extensions/meet/meet.js" });
    const status = () => page.evaluate(() => window.frame);
    await expect
      .poll(status)
      .toEqual({ muted: false, joined: true, speaker: "Priya" });
    await page
      .locator("button")
      .last()
      .evaluate((b) => b.setAttribute("aria-label", "Turn on microphone"));
    await expect
      .poll(status)
      .toEqual({ muted: true, joined: true, speaker: "Priya" });
    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<span aria-label="Sunil is speaking"></span>',
      ),
    );
    await expect
      .poll(status)
      .toEqual({ muted: true, joined: true, speaker: null });
    await page.evaluate(() => {
      document.querySelectorAll("span").forEach((node) => node.remove());
      document.querySelector("[data-participant-id]").innerHTML =
        '<span class="notranslate">Amit</span><div class="v5h6Xc"></div>';
    });
    await expect
      .poll(status)
      .toEqual({ muted: true, joined: true, speaker: "Amit" });
    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div data-participant-id="2"><span class="notranslate">Priya</span><div class="v5h6Xc"></div></div>',
      ),
    );
    await expect
      .poll(status)
      .toEqual({ muted: true, joined: true, speaker: null });
    await page.evaluate(() =>
      document
        .querySelector('[data-participant-id="2"]')
        .setAttribute("data-is-speaking", "true"),
    );
    await expect
      .poll(status)
      .toEqual({ muted: true, joined: true, speaker: "Priya" });
    await page
      .locator("button")
      .evaluateAll((buttons) => buttons.forEach((b) => b.remove()));
    await expect
      .poll(status)
      .toEqual({ muted: null, joined: false, speaker: null });
    console.log("Meet fixture passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

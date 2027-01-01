const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";

async function verify(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1250, height: 810 },
      reducedMotion: "reduce",
      colorScheme: "dark",
      deviceScaleFactor: 2,
    });
    page.setDefaultTimeout(6500);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.goto(url + "/screenshots.html?screen=settings");
    const controls = page
      .locator(".vox-glass-control")
      .filter({ has: page.locator("#vox-chat-trigger") });
    const shot = async (name) => {
      if (process.env.VOICE_SHOTS && engine === chromium)
        await controls.screenshot({
          path: process.env.VOICE_SHOTS + "/" + name + ".png",
        });
    };
    await expect(button("Talk to Vox")).toBeVisible();
    await shot("idle");
    await button("Talk to Vox").click();
    await expect(controls.locator(".voice-mic svg")).toHaveCount(1);
    await expect(
      button("Microphone settings").locator(".lucide-sliders-horizontal"),
    ).toBeVisible();
    await button("Mute microphone").click();
    await expect(button("Unmute microphone")).toBeVisible();
    await button("Microphone settings").click();
    await page.getByRole("menuitem", { name: "USB microphone" }).click();
    await button("Microphone settings").click();
    await expect(
      page.getByRole("menuitem", { name: "USB microphone" }).locator("svg"),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Unmute microphone")).toBeVisible();
    await shot("muted");
    await button("Unmute microphone").click();
    await button("Open Vox chat").click();
    await expect(page.locator("#vox-chat")).toBeVisible();
    await button("Close Vox chat").click();
    await page.mouse.move(20, 20);
    for (const theme of ["dark", "light"]) {
      for (const accent of ["blue", "red", "orange"]) {
        await page.evaluate(
          (colors) => Object.assign(document.documentElement.dataset, colors),
          { theme, accent },
        );
        for (const selector of [".voice-mic", ".voice-chat"]) {
          const icon = controls.locator(selector);
          await expect(icon).toHaveCSS("background-image", "none");
          await expect(icon).toHaveCSS("border-width", "0px");
          await expect(icon.locator("svg")).toBeVisible();
        }
        await shot(theme + "-" + accent);
      }
    }
    await button("Toggle Sidebar").click();
    for (const name of [
      "Mute microphone",
      "Open Vox chat",
      "Microphone settings",
      "End session",
    ])
      await expect(button(name)).toBeInViewport();
    await button("End session").click();
    await expect(button("Talk to Vox")).toBeVisible();
    await expect(button("Microphone settings")).toHaveCount(0);
    console.log(
      "PASS",
      engine.name(),
      "voice controls, input selection, chat and hang up",
    );
  } finally {
    await browser.close();
  }
}
(async () => {
  await verify(chromium);
  await verify(webkit);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
async function run(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1240, height: 820 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (["warning", "error"].includes(m.type())) errors.push(m.text());
    });
    const size = (width) => page.setViewportSize({ width, height: 820 });
    const sidebar = page.locator('[data-slot="sidebar"][data-state]');
    const state = (value) =>
      expect(sidebar).toHaveAttribute("data-state", value);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.goto(url + "/screenshots.html?screen=blueprint");
    await click("Four-stroke engine");
    const chat = page.locator("#vox-chat");
    const handle = page.getByRole("separator", { name: "Resize Vox chat" });
    const width = async () => Math.round((await chat.boundingBox()).width);
    const checkDock = async () => {
      // Measure both columns on one animation frame during sidebar transitions.
      const [main, right] = await chat.evaluate((panel) => [
        document.querySelector("main").getBoundingClientRect().toJSON(),
        panel.getBoundingClientRect().toJSON(),
      ]);
      expect(main.width).toBeGreaterThan(200);
      expect(main.x + main.width).toBeLessThanOrEqual(right.x);
      expect(right.x + right.width).toBeLessThanOrEqual(
        page.viewportSize().width,
      );
      await expect(chat.getByLabel("Ask Vox to draw or edit")).toBeInViewport();
    };
    await expect(chat).toBeVisible();
    const draft = chat.getByLabel("Ask Vox to draw or edit");
    const sheet = page.getByLabel("Scroll drawing", { exact: true });
    await expect(page.locator(".bp-composer")).toHaveCount(0);
    await expect(page.getByLabel("Ask Vox to draw or edit")).toHaveCount(1);
    await draft.fill("Explain this valve");
    await sheet.press("PageDown");
    await expect(sheet).toHaveAttribute("data-offset", "300");
    const docked = (await sheet.boundingBox()).width;
    await click("Close chat");
    await expect(page.getByLabel("Ask Vox to draw or edit")).toHaveCount(0);
    await expect
      .poll(async () => (await sheet.boundingBox()).width)
      .toBeGreaterThan(docked);
    await click("Ask Vox");
    await expect(draft).toHaveValue("Explain this valve");
    await expect(sheet).toHaveAttribute("data-offset", "300");
    await state("expanded");
    await checkDock();
    const before = await width();
    await handle.press("ArrowLeft");
    await expect.poll(width).toBe(before + 16);
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 34, box.y + 100, {
      steps: 4,
    });
    await page.mouse.up();
    await expect.poll(width).toBe(before + 50);
    for (const theme of ["dark", "light"]) {
      for (const [accent, w] of [
        ["blue", 980],
        ["orange", 979],
        ["red", 700],
      ]) {
        await page.evaluate(
          ({ theme, accent }) =>
            Object.assign(document.documentElement.dataset, { theme, accent }),
          { theme, accent },
        );
        await size(w);
        await state(w >= 980 ? "expanded" : "collapsed");
        await checkDock();
        if (process.env.DOCK_SCREENSHOTS)
          await page.screenshot({
            path: process.env.DOCK_SCREENSHOTS + "/" + theme + w + ".png",
          });
      }
    }
    await page.getByLabel("Close chat", { exact: true }).press("Escape");
    await state("expanded");
    await expect(chat).toHaveCount(0);
    await size(930);
    await click("Toggle Sidebar");
    await click("Open Vox chat");
    await click("Close chat");
    await state("collapsed");
    await click("Toggle Sidebar");
    await click("Open Vox chat");
    await state("collapsed");
    await size(1240);
    await state("expanded");
    await expect.poll(width).toBe(before + 50);
    await click("Close chat");
    await size(950);
    await page.goto(url + "/screenshots.html?screen=day");
    await page.locator(".timeline-matrix-event").first().click();
    await state("collapsed");
    await click("Open Vox chat");
    await click("Close chat");
    await state("collapsed");
    await click("Close details");
    await state("expanded");
    expect(errors).toEqual([]);
    console.log(
      engine.name(),
      "PASS dock, resizing, responsive sidebar and stacked inspectors",
    );
  } finally {
    await browser.close();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await run(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

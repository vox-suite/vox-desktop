const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  const browser = await (
    process.env.BLUEPRINT_WEBKIT ? webkit : chromium
  ).launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1240, height: 820 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const snap = async (name) => {
      if (process.env.BLUEPRINT_SCREENSHOTS)
        await page.screenshot({
          path: process.env.BLUEPRINT_SCREENSHOTS + "/" + name + ".png",
        });
    };
    await page.goto(url + "/screenshots.html?screen=blueprint");
    await expect(page.getByText("What should we draw?")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await snap("start");
    await page.getByLabel("Example length").fill("2048");
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "dark"),
    );
    await button("Four-stroke engine").click();
    await expect(page.locator(".bp-engine").first()).toBeVisible();
    await page.mouse.move(10, 10);
    await page.evaluate(() => document.fonts.ready);
    await snap("engine");
    const timeline = page.locator(".bp-timeline");
    await expect(timeline.locator('select, input[type="number"]')).toHaveCount(
      0,
    );
    await expect(
      page.getByLabel("Playback speed").getByRole("button"),
    ).toHaveText(["1×", "2×", "3×"]);
    for (const speed of ["2×", "3×", "1×"]) {
      await button(speed).click();
      await expect(button(speed)).toHaveAttribute("aria-pressed", "true");
    }
    await expect(page.locator(".bp-clip")).toHaveCount(96);
    await page.getByRole("slider", { name: "Seek slideshow" }).press("End");
    await expect(page.locator(".bp-stage-title")).toContainText("Exhaust");
    await page.getByRole("slider", { name: "Seek slideshow" }).press("Home");
    await button("Play slideshow").click();
    await button("Pause slideshow").click();
    await button("Next slide").click();
    await expect(
      page.getByLabel("Blueprint slideshow").locator("h2"),
    ).toContainText("Intake");
    await button("Sheet view").click();
    await expect(button("Select line 2")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByLabel("Go to line").fill("2048");
    await button("Go").click();
    await expect(button("Select line 2048")).toBeInViewport();
    await expect(page.locator(".bp-line").last()).toContainText("Exhaust");
    await button("Edit line").click();
    await page.getByLabel("Explanation").fill("At the end of the stroke");
    await button("Apply changes").click();
    await expect(page.getByText("At the end of the stroke")).toBeInViewport();
    await button("Undo").click();
    await expect(page.getByText("At the end of the stroke")).toHaveCount(0);
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "light"),
    );
    await button("New drawing").click();
    await button("Worked integrals").click();
    await expect(page.locator(".bp-expression").first()).toBeVisible();
    await page.mouse.move(10, 10);
    await page.evaluate(() => document.fonts.ready);
    await snap("integrals");
    await page.getByLabel("Go to line").fill("23");
    await button("Go").click();
    await expect(button("Select line 23")).toBeInViewport();
    await button("New drawing").click();
    await button("Add step").click();
    await page.getByLabel("Label", { exact: true }).fill("Cross-section");
    await page.getByText("Sketch on the sheet").click();
    const pad = page.locator(".bp-sketchpad");
    await pad.scrollIntoViewIfNeeded();
    const bounds = await pad.boundingBox();
    await page.mouse.move(bounds.x + 20, bounds.y + 20);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 70, bounds.y + 40, { steps: 7 });
    await page.mouse.up();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Add step" })
      .click();
    await expect(page.locator(".bp-line polyline")).toBeVisible();
    await button("New drawing").click();
    await button("Podcast plan").click();
    await button("Flow view").click();
    const nodes = page.locator(".bp-block");
    const edges = page.locator(".bp-sheet .react-flow__edge");
    await expect(nodes).toHaveCount(4);
    await expect(edges).toHaveCount(3);
    await snap("example");
    const first = nodes.first();
    await first.click();
    await button("Edit step").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Label", { exact: true }).fill("Design");
    await button("Insert 💡").click();
    await dialog.getByLabel("Equation (LaTeX)").fill("\\frac{1}{x+1}");
    await button("Apply changes").click();
    await expect(first).toContainText("Design💡");
    await expect(first.locator(".katex")).toHaveCount(1);
    await snap("math");
    await button("Add step").click();
    await dialog.getByLabel("Label", { exact: true }).fill("Distribution");
    await dialog.getByRole("button", { name: "Add step" }).click();
    await expect(nodes).toHaveCount(5);
    await page
      .getByLabel("Connect to", { exact: true })
      .selectOption("research");
    await expect(edges).toHaveCount(4);
    await button("Undo").click();
    await expect(edges).toHaveCount(3);
    await button("Redo").click();
    await expect(edges).toHaveCount(4);
    await button("Remove step").click();
    await expect(nodes).toHaveCount(4);
    await expect(edges).toHaveCount(3);
    await first.click();
    const pos = async () =>
      first.locator("..").evaluate((el) => el.style.transform);
    const old = await pos();
    const box = await first.boundingBox();
    await page.mouse.move(box.x + 22, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + 55, box.y + 80, { steps: 8 });
    await page.mouse.up();
    await expect.poll(pos).not.toEqual(old);
    await button("Undo").click();
    await expect.poll(pos).toEqual(old);
    await button("Tasks").click();
    await button("Blueprint").click();
    await expect(button("Sheet view")).toBeVisible();
    await expect(nodes).toHaveCount(4);
    await expect(first).toContainText("Design💡");
    await button("New drawing").click();
    await page.getByLabel("Ask Vox to draw or edit").fill("draw a plan");
    await button("Send to Vox").click();
    await expect(nodes).toHaveCount(2);
    await expect(edges).toHaveCount(1);
    await expect(page.getByText("Here’s a sample plan.")).toBeVisible();
    for (const theme of ["light", "dark"]) {
      for (const accent of ["blue", "red", "orange"]) {
        await page.evaluate(
          ([theme, accent]) => {
            document.documentElement.dataset.theme = theme;
            document.documentElement.dataset.accent = accent;
          },
          [theme, accent],
        );
        for (const width of [1240, 620]) {
          await page.setViewportSize({ width, height: 740 });
          await button("Fit drawing").click();
          await expect(button("Add step")).toBeInViewport();
          await expect(button("Send to Vox")).toBeInViewport();
          await expect(first).toBeInViewport();
          await snap(theme + accent + width);
        }
      }
    }
    expect(errors).toEqual([]);
    console.log(
      "PASS Blueprint editing, undo, math, typed replies, navigation, themes and sizing",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

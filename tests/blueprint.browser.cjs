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
    await expect(
      page.getByRole("heading", { name: "Blueprints" }),
    ).toBeVisible();
    await expect(page.locator("#vox-chat")).toHaveCount(0);
    await snap("library");
    await button("New blueprint").click();
    await expect(page.locator('.bp-ink-layer[data-tool="pen"]')).toBeVisible();
    await expect(
      page.getByText(
        /Add step|Example length|Start Talk to Vox|Worked integrals|Live tutor|New session/,
      ),
    ).toHaveCount(0);
    await button("Chat").click();
    const composer = page.getByLabel("Ask Vox to draw or edit");
    await composer.fill("draw a plan");
    await composer.press("Shift+Enter");
    await expect(composer).toHaveValue("draw a plan\n");
    await composer.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Write the story" }).first(),
    ).toBeVisible();
    await expect(page.getByText("Here’s a sample plan.")).toBeVisible();
    await button("Close chat").click();
    await button("Flow view").click();
    const nodes = page.locator(".react-flow__node");
    await expect(nodes).toHaveCount(2);
    await expect(page.locator(".react-flow__edge")).toHaveCount(1);
    await button("Undo").click();
    await expect(nodes).toHaveCount(0);
    await button("Redo").click();
    await expect(nodes).toHaveCount(2);
    await button("All blueprints").click();
    await expect(page.locator(".bp-library-row")).toContainText(
      "Write the story",
    );
    await page.locator(".bp-library-row").click();
    await expect(nodes).toHaveCount(2);
    for (const theme of ["light", "dark"])
      for (const accent of ["blue", "red", "orange"]) {
        await page.evaluate(
          ([theme, accent]) =>
            Object.assign(document.documentElement.dataset, { theme, accent }),
          [theme, accent],
        );
        for (const width of [1240, 620]) {
          await page.setViewportSize({ width, height: 740 });
          await button("Fit drawing").click();
          await expect(nodes.first()).toBeInViewport();
          await expect(button("Chat")).toBeInViewport();
          await snap(theme + accent + width);
        }
      }
    expect(errors).toEqual([]);
    console.log(
      "PASS library-first, unified board, composer, undo, graph, re-entry, themes and sizing",
    );
  } finally {
    await browser.close();
  }
})();

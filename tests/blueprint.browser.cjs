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
    await page.setViewportSize({ width: 1240, height: 820 });
    await button("All blueprints").click();
    await button("New blueprint").click();
    const ask = async (text) => {
      await button("Chat").click();
      await composer.fill(text);
      await composer.press("Enter");
      await button("Close chat").click();
    };
    await page.evaluate(() =>
      sessionStorage.setItem("fixture.offline", "true"),
    );
    await ask("Show a long engine sheet");
    await expect(button("Retry save")).toBeVisible();
    await page.evaluate(() => sessionStorage.removeItem("fixture.offline"));
    await button("Retry save").click();
    await expect(button("Retry save")).toHaveCount(0);
    await expect(page.locator(".bp-engine").first()).toBeVisible();
    await button("All blueprints").click();
    await button("New blueprint").click();
    await ask("Quiz me on integrals");
    const answer = page.getByLabel("Your answer", { exact: true });
    await answer.fill("x² + C");
    await button("Submit answer").click();
    await expect(page.locator(".bp-answer s")).toHaveText("x² + C");
    await expect(page.locator(".bp-answer")).toContainText("Divide by two");
    await expect(answer).toHaveCount(0);
    await snap("correction");
    await ask("Quiz me again");
    await answer.fill("x²/2 + C");
    await button("Submit answer").click();
    await expect(page.getByText("Correct", { exact: true })).toBeVisible();
    await expect(page.locator(".bp-answer s")).toHaveCount(1);
    await page.reload();
    await page
      .locator(".bp-library-row")
      .filter({ hasText: "Integration practice" })
      .first()
      .click();
    await expect(page.locator(".bp-answer s")).toHaveText("x² + C");
    await expect(page.getByText("Correct", { exact: true })).toBeVisible();
    await expect(answer).toHaveCount(0);
    // Simulate a second device committing a new revision of this sheet.
    await page.evaluate(() => {
      const key = "fixture.blueprints";
      const rows = JSON.parse(sessionStorage.getItem(key));
      rows.find((row) => row.document.drawing.title === "Integration practice")
        .revision++;
      sessionStorage.setItem(key, JSON.stringify(rows));
    });
    await ask("Quiz me once more");
    await button("Save a copy").click();
    await expect(
      page.getByRole("alert").filter({ hasText: "unsaved" }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        JSON.parse(sessionStorage.getItem("fixture.blueprints"))
          .filter(
            (row) => row.document.drawing.title === "Integration practice",
          )
          .map((row) => row.document.drawing.steps.length),
      ),
    ).toEqual([2, 3]);
    expect(errors).toEqual([]);
    console.log(
      "PASS library-first, unified board, composer, undo, graph, re-entry, themes and sizing",
    );
  } finally {
    await browser.close();
  }
})();

const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 800 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(4000);
    await page.addInitScript(() => {
      window.entries = [];
      window.addEventListener("fixture-kram", (e) =>
        window.entries.push(e.detail),
      );
    });
    const url =
      (process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432") +
      "/screenshots.html?screen=";
    await page.goto(url + "settings");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = async (name) => button(name).click();
    await page.getByRole("tab", { name: "Actions" }).click();
    await expect(page.getByText("No actions yet")).toBeVisible();
    for (const [type, name, value] of [
      ["Count", "Pages", 12],
      ["Mark", "Breathe", null],
      ["Measure", "Walk", 1.5],
      ["Choose", "Book", 1],
      ["Time", "Sketch", 15],
    ]) {
      await click("New action");
      await expect(button("Add action")).toBeDisabled();
      const icon = {
        Count: "book",
        Mark: "leaf",
        Measure: "weight",
        Choose: "spark",
        Time: "library",
      }[type];
      await click(icon);
      await expect(button(icon)).toHaveAttribute("aria-pressed", "true");
      await page.getByLabel("Action name").fill(name);
      await page.getByLabel("Why it matters").fill("A quiet moment");
      if (type === "Count") {
        const wheel = page.locator(".action-wheel");
        const bounds = await wheel.boundingBox();
        await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 52);
        await page.mouse.down();
        await page.mouse.move(
          bounds.x + bounds.width / 2 - 154,
          bounds.y + 78,
          { steps: 12 },
        );
        await page.mouse.up();
        await expect(button("Count")).toHaveAttribute("aria-pressed", "true");
        await page.mouse.wheel(0, -110);
        await expect(button("Mark")).toHaveAttribute("aria-pressed", "true");
      }
      await click(type);
      const wheel = page.locator(".action-wheel");
      const cardBox = await page.locator("form.action-studio").boundingBox();
      const wheelBox = await wheel.boundingBox();
      expect(
        Math.abs(cardBox.y + cardBox.height - wheelBox.y - wheelBox.height),
      ).toBeLessThan(2);
      await expect(wheel.locator(".action-sector > circle")).toHaveCount(0);
      if (type === "Count") {
        for (const theme of ["light", "dark"])
          for (const accent of ["orange", "blue", "red"]) {
            await page.evaluate(
              ([theme, accent]) =>
                Object.assign(document.documentElement.dataset, {
                  theme,
                  accent,
                }),
              [theme, accent],
            );
            await page.locator(".action-studio").screenshot({
              path: "/tmp/vox-actions-" + theme + "-" + accent + ".png",
            });
          }
      }
      if (type === "Choose")
        await page.getByLabel("Labels", { exact: true }).fill("Dune, Emma");
      if (type === "Measure")
        await page.getByLabel("Unit", { exact: true }).fill("km");
      await click("Add action");
      await page.getByRole("button", { name: name + " Not yet" }).click();
      if (type === "Choose") {
        await click("Increase");
        await expect(page.getByText("Emma")).toBeVisible();
      } else if (value != null)
        await page.getByLabel("Amount", { exact: true }).fill(String(value));
      await click("Record");
      await expect(page.getByText("Recorded", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.entries.at(-1))).toMatchObject({
        source: "mac",
        value,
      });
    }
    expect(
      await page.evaluate(
        () => new Set(window.entries.map((v) => v.operation_id)).size,
      ),
    ).toBe(5);
    await page.setViewportSize({ width: 390, height: 740 });
    await click("New action");
    await page
      .locator(".action-studio")
      .screenshot({ path: "/tmp/vox-actions-compact.png" });
    expect(
      (await page.locator(".action-wheel").boundingBox()).width,
    ).toBeGreaterThan(300);
    await page.goto(url + "briefing");
    await expect(page.locator(".home-clock")).toBeVisible();
    await expect(button("Actions")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("vox-kram")));
    const dialog = page.getByRole("dialog", { name: "Actions" });
    await expect(dialog).toBeVisible();
    await page.setViewportSize({ width: 390, height: 710 });
    await expect(dialog.getByText("Pages")).toBeVisible();
    await dialog.screenshot({ path: "/tmp/vox-actions-list.png" });

    console.log("PASS Actions settings, 5 modes, 6 palettes and compact list");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

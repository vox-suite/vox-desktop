const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";

(async () => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 950, height: 760 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(5000);
      await page.goto(url + "/tests/blueprint-tutor.html");
      const button = (name) => page.getByRole("button", { name, exact: true });
      await button("New blueprint").click();
      await page.waitForFunction(() => window.contexts.at(-1)?.token);
      await page.evaluate(() =>
        window.deliver({
          type: "blueprint",
          reply: "Engine",
          blueprint: {
            token: window.contexts.at(-1).token,
            operations: [
              { kind: "sheet", topic: "engine", count: 12 },
              { kind: "playback", ms: 2400 },
            ],
          },
        }),
      );
      const pane = page.getByLabel("Scroll drawing", { exact: true });
      const rail = pane.getByRole("navigation", { name: "Drawing steps" });
      const marks = rail.getByRole("button");
      const current = rail.locator('[aria-current="step"]');
      await expect(marks).toHaveCount(12);
      await expect(current).toHaveAccessibleName(/^Step 1,/);
      await expect(pane.getByText(/Scroll to explore|Scroll back/)).toHaveCount(
        0,
      );
      await expect(pane).toHaveAttribute("data-offset", "0");
      await pane.hover();
      await page.mouse.wheel(0, 380);
      await expect(current).toHaveAccessibleName(/^Step 2,/);
      const seventh = marks.nth(6);
      await seventh.hover();
      const preview = seventh.locator(".bp-step-preview");
      await expect(preview).toBeVisible();
      await expect(preview).toContainText("Power");
      await expect(current).toHaveAccessibleName(/^Step 2,/);
      await seventh.click();
      await expect(pane).toHaveAttribute("data-offset", "1800");
      await page.mouse.move(120, 160);
      await expect(preview).toBeHidden();
      await seventh.press("ArrowDown");
      await expect(marks.nth(7)).toBeFocused();
      await page.keyboard.press("End");
      await expect(marks.last()).toBeFocused();
      await page.keyboard.press("Home");
      await expect(marks.first()).toBeFocused();
      await page.setViewportSize({ width: 510, height: 610 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(
        () => (document.documentElement.dataset.theme = "light"),
      );
      const box = await rail.boundingBox();
      const x = box.x + box.width / 2;
      await page.mouse.move(x, box.y + 5);
      await page.mouse.down();
      await page.mouse.move(x, box.y + box.height - 5, { steps: 10 });
      await page.mouse.up();
      await expect(current).toHaveAccessibleName(/^Step 12,/);
      await expect(pane.locator("h2")).toContainText("Exhaust");
      await expect(rail.locator(".bp-step-preview:visible")).toHaveCount(1);
      await expect(marks.last().locator(".bp-step-preview")).toBeInViewport({
        ratio: 1,
      });
      await page.reload();
      await button("New blueprint").click();
      await page.waitForFunction(() => window.contexts.at(-1)?.token);
      await page.evaluate(() =>
        window.deliver({
          blueprint: {
            token: window.contexts.at(-1).token,
            operations: [{ kind: "sheet", topic: "engine", count: 2048 }],
          },
          reply: "Engine",
        }),
      );
      await expect(marks).toHaveCount(25);
      await marks.last().click();
      await expect(current).toHaveAccessibleName(/^Step 2048,/);
      await marks.last().press("ArrowUp");
      await expect(current).toHaveAccessibleName(/^Step 2047,/);
      await marks.last().click();
      await expect(current).toHaveAccessibleName(/^Step 2048,/);
      await marks.first().click();
      await expect(current).toHaveAccessibleName(/^Step 1,/);
      expect(errors).toEqual([]);
      console.log(engine.name(), "Blueprint step rail passed");
    } finally {
      await browser.close();
    }
  }
})();

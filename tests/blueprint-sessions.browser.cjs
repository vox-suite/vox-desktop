const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1050, height: 780 },
      });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (["warning", "error"].includes(message.type()))
          errors.push(message.text());
      });
      await page.goto(url + "/tests/blueprint-tutor.html");
      const button = (name) => page.getByRole("button", { name, exact: true });
      const menu = () => button("Blueprint sessions").click();
      const item = (name) => page.getByRole("menuitem", { name });
      const pick = async (name) => {
        await menu();
        await item(name).click();
      };
      const draft = page.getByLabel("Ask Vox to draw or edit");
      const current = () => page.evaluate(() => window.contexts.at(-1));
      const send = (packet) => page.evaluate((p) => window.deliver(p), packet);
      const start = async (label, id, exercise) => {
        await button("Live tutor").click();
        await page.waitForFunction(() => window.contexts.at(-1)?.tutor);
        const { token, sheet_session } = await current();
        expect(sheet_session).toBeTruthy();
        const reply = "Let u be x squared.";
        await send({
          tutor: "running",
          lesson: { exercise, total: 8 },
          reply,
          blueprint: {
            token,
            operations: [
              { kind: "add", id, label, math: "u=x^2+1", note: reply },
            ],
          },
        });
        await expect(button("Pause")).toBeVisible();
        await send({
          type: "ink",
          id,
          elapsed: 1700,
          duration: 5000,
          held: true,
        });
        await expect(page.locator(".bp-expression[data-written]")).toHaveCount(
          1,
        );
        return await current();
      };
      const math = await start("Integrals", "math", 3);
      await draft.fill("Why substitute?");
      await pick("New session");
      await expect(draft).toHaveValue("");
      await expect.poll(current).toBeNull();
      const other = await start("Motion", "physics", 5);
      expect(other.sheet_session).not.toBe(math.sheet_session);
      await send({
        tutor: "done",
        reply: "Wrong sheet",
        blueprint: {
          token: math.token,
          operations: [
            {
              kind: "add",
              id: "foreign",
              label: "Wrong sheet",
              note: "Wrong sheet",
            },
          ],
        },
      });
      await expect(page.getByText("Wrong sheet")).toHaveCount(0);
      await pick("New session");
      await button("Four-stroke engine").click();
      await button("3×").click();
      await button("Next slide").click();
      const slider = page.getByLabel("Seek slideshow");
      const position = await slider.inputValue();
      expect(Number(position)).toBeGreaterThan(0);
      if (process.env.BLUEPRINT_SCREENSHOTS) {
        await menu();
        await page.waitForTimeout(350);
        await page.screenshot({
          path:
            process.env.BLUEPRINT_SCREENSHOTS +
            "/sessions-" +
            engine.name() +
            ".png",
        });
        await page.keyboard.press("Escape");
      }
      for (const [name, lesson, context] of [
        ["Motion", 5, other],
        ["Integrals", 3, math],
      ]) {
        await pick(name);
        await expect(button("Continue")).toBeVisible();
        await expect(page.getByRole("status")).toContainText(
          "Problem " + lesson + " of 8",
        );
        await expect(page.locator(".bp-expression[data-written]")).toHaveCount(
          1,
        );
        const fresh = await current();
        expect(fresh.sheet_session).toBe(context.sheet_session);
        expect(fresh.token).not.toBe(context.token);
        expect(fresh.total).toBe(1);
        expect(fresh.selected).toBe(context.selected);
        expect(await page.evaluate(() => window.messages)).toEqual([]);
      }
      await expect(draft).toHaveValue("Why substitute?");
      await button("Continue").click();
      expect(await page.evaluate(() => window.messages)).toEqual(["Continue"]);
      await button("End tutor").click();
      await button("Undo").click();
      await expect(button("Worked integrals")).toBeVisible();
      await button("Redo").click();
      await pick("Four-stroke");
      await expect(button("3×")).toHaveAttribute("aria-pressed", "true");
      await expect(slider).toHaveValue(position);
      await expect(button("Play slideshow")).toBeVisible();
      await pick("Close current session");
      await button("Cancel").click();
      await expect(slider).toHaveValue(position);
      await pick("Close current session");
      await button("Discard session").click();
      await expect(button("Continue")).toBeVisible();
      for (const width of [640, 340]) {
        await page.setViewportSize({ width, height: 770 });
        await page.evaluate((width) => {
          document.documentElement.dataset.theme =
            width === 340 ? "dark" : "light";
          document.documentElement.dataset.accent =
            width === 340 ? "orange" : "red";
        }, width);
        await menu();
        await expect(item("Four-stroke")).toHaveCount(0);
        await expect(item("Integrals")).toBeVisible();
        await expect(item("New session")).toBeInViewport();
        await page.waitForTimeout(300);
        if (process.env.BLUEPRINT_SCREENSHOTS)
          await page.screenshot({
            path:
              process.env.BLUEPRINT_SCREENSHOTS +
              "/sessions-" +
              engine.name() +
              width +
              ".png",
          });
        await page.keyboard.press("Escape");
      }
      await pick("Integrals");
      await expect(button("Live tutor")).toBeVisible();
      await expect(draft).toHaveValue("Why substitute?");
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS three Blueprint sessions, parked ink, draft, undo, playback, close and stale events",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

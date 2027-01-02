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
      const menu = () => button("All blueprints").click();
      const pick = async (name) => {
        if (await button("All blueprints").count()) await menu();
        await page
          .getByRole("button", { name: new RegExp(name) })
          .first()
          .click();
        if (!name.startsWith("Four")) await button("Chat").click();
      };
      const draft = page.getByLabel("Ask Vox to draw or edit");
      const current = () => page.evaluate(() => window.contexts.at(-1));
      const send = (packet) => page.evaluate((p) => window.deliver(p), packet);
      const start = async (label, id, exercise) => {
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
      await pick("New blueprint");
      const math = await start("Integrals", "math", 3);
      await draft.fill("Why substitute?");
      await pick("New blueprint");
      await expect(draft).toHaveValue("");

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
      await pick("New blueprint");
      await button("Close chat").click();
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
      const view = page.getByLabel("Scroll drawing", { exact: true });
      await view.evaluate((el) => (el.scrollTop = 415));
      await expect(view).toHaveAttribute("data-offset", "415");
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
        await expect(page.getByLabel("Lesson progress")).toContainText(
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
      await expect(button("Add step")).toHaveCount(0);
      await pick("Four-stroke");

      await expect(view).toHaveAttribute("data-offset", "415");
      await menu();
      await expect(page.locator(".bp-library-row")).toHaveCount(3);
      await expect.poll(current).toBeNull();
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS independent lessons, stale messages, draft, scroll and library",
      );
    } finally {
      await browser.close();
    }
  }
})();

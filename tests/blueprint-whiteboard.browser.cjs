const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const engine of [webkit, chromium]) {
    const b = await engine.launch();
    try {
      const page = await b.newPage({ viewport: { width: 1200, height: 810 } }),
        errors = [];
      page.setDefaultTimeout(5200);
      page.on("pageerror", (e) => errors.push(e.message));
      const btn = (name) => page.getByRole("button", { name, exact: true });
      const load = async (mode) => {
        await page.goto(url + "/tests/blueprint-tutor.html");
        await btn(mode).click();
        await page.waitForFunction(() => window.contexts.at(-1)?.scene_v1);
      };
      const row = {
        kind: "add",
        id: "drive",
        label: "Drive",
        note: "The input gear turns.",
        scene: [
          ["gear", "Input", 180, 160, 24, 5, 2],
          ["mesh", "Output", "Input", 48, 0],
        ],
      };
      const send = (operations, tutor, token) =>
        page.evaluate(
          ({ operations, tutor, token }) =>
            window.deliver({
              type: "blueprint",
              blueprint: {
                token: token ?? window.contexts.at(-1).token,
                operations,
              },
              reply: operations[0].note || "Note the ratio.",
              tutor,
              lesson: { exercise: 1, total: 3 },
              duration: 8000,
            }),
          { operations, tutor, token },
        );
      const context = () => page.evaluate(() => window.contexts.at(-1));
      const marks = page.locator("[data-part-name]");
      const add = [
        { kind: "mark", part: "ratio", shape: ["text", 300, 34, "2 : 1"] },
        { kind: "mark", part: "pointer", shape: ["arrow", 84, 34, 144, 105] },
      ];
      const erase = [{ kind: "erase", part: "pointer" }];
      const pane = page.locator(".bp-show"),
        driver = page.locator('[data-part="Input"]');
      await load("Voice edits");
      await send([row]);
      await expect(driver).toBeVisible();
      await pane.evaluate((el) => (el.scrollTop = 375));
      await expect(driver).toHaveAttribute("transform", "rotate(360)");
      const same = async () => {
        await expect(driver).toHaveAttribute("transform", "rotate(360)");
        await expect(pane).toHaveAttribute("data-offset", "375");
      };
      const stale = (await context()).token;
      await send(add);
      await expect(marks).toHaveCount(2);
      await same();
      await expect
        .poll(async () => (await context()).board)
        .toEqual(["ratio", "pointer"]);
      await send(erase, undefined, stale);
      await expect(marks).toHaveCount(2);
      await send(erase);
      await expect(marks).toHaveCount(1);
      await expect(marks).toContainText("2 : 1");
      await same();
      await btn("Pen").click();
      const box = await page.locator(".bp-ink-layer").boundingBox();
      const x = box.x + box.width * 0.5,
        y = box.y + box.height * 0.62;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 20, y + 6);
      await send([add[1]]);
      await expect(marks).toHaveCount(2);
      const overlapping = (await context()).token;
      await page.mouse.move(x + 64, y + 20, { steps: 9 });
      await page.mouse.up();
      await expect(marks).toHaveCount(3);
      await expect(page.locator('[data-author="user"]')).toHaveCount(1);
      await expect.poll(async () => (await context()).user_ink?.length).toBe(1);
      expect((await context()).token).toBe(overlapping);
      await send(erase, undefined, overlapping);
      await expect(marks).toHaveCount(2);
      await btn("Erase annotation").click();
      await page.mouse.click(x + 32, y + 10);
      await expect(marks).toHaveCount(1);
      await btn("Undo").click();
      await expect(marks).toHaveCount(2);
      await btn("Wipe ink").click();
      await expect(marks).toHaveCount(0);
      await same();
      await btn("Finish drawing").click();
      await load("Live tutor");
      await send([row], "running");
      await expect(driver).toBeVisible();
      await page.evaluate(() =>
        window.deliver({
          type: "ink",
          id: "drive",
          held: true,
          interrupted: true,
          elapsed: 4000,
          duration: 8000,
        }),
      );
      await expect(driver).toHaveAttribute("transform", "rotate(360)");
      await btn("Pen").click();
      const board = await page.locator(".bp-ink-layer").boundingBox();
      const px = board.x + board.width * 0.33,
        py = board.y + board.height * 0.31;
      await page.mouse.move(px, py);
      await page.mouse.down();
      await page.mouse.move(px + 44, py + 20, { steps: 6 });
      await page.mouse.up();
      await expect.poll(async () => (await context()).user_ink?.length).toBe(1);
      await btn("Finish drawing").click();
      await send(add, "paused");
      await expect(marks).toHaveCount(3);
      await send(erase, "paused");
      await expect(marks).toHaveCount(2);
      await send([{ kind: "wipe" }], "paused");
      await expect(marks).toHaveCount(1);
      await expect(page.locator('[data-author="user"]')).toHaveCount(1);
      await expect(driver).toHaveAttribute("transform", "rotate(360)");
      await btn("Continue").click();
      await page.evaluate(() =>
        window.deliver({
          type: "ink",
          id: "drive",
          held: true,
          elapsed: 6000,
          duration: 8000,
        }),
      );
      await expect(driver).toHaveAttribute("transform", "rotate(540)");
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS voice ink, stale edits, pen, erase, undo, wipe, paused tutor and pose continuity",
      );
    } finally {
      await b.close();
    }
  }
})();

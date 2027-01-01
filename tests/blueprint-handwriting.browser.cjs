const { webkit, chromium, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const engine of [webkit, chromium]) {
    const b = await engine.launch();
    try {
      const p = await b.newPage({ viewport: { width: 1160, height: 790 } });
      p.setDefaultTimeout(5500);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const button = (name) => p.getByRole("button", { name, exact: true });
      const count = () =>
        p.evaluate(() => window.contexts.filter((c) => c?.watch).length);
      const expectFrame = async (n) => {
        await expect.poll(count).toBe(n);
        return await p.evaluate(() => {
          const { watch, revision, token } = window.contexts
            .filter((c) => c?.watch)
            .at(-1);
          return { id: watch.id, revision, token, png: watch.png.slice(0, 16) };
        });
      };
      const reply = (frame, status) =>
        p.evaluate(
          ([frame, status]) =>
            window.deliver({
              ...frame,
              type: "blueprint_review",
              spoken: true,
              review: status && {
                status,
                hint: "Check the exponent.",
                latex: "x^3",
              },
            }),
          [frame, status],
        );
      await p.goto(url + "/tests/blueprint-tutor.html");
      await button("New blueprint").click();
      await button("Pen").click();
      const watcher = button("Share ink with Vox");
      await expect(watcher).toHaveAttribute("aria-pressed", "true");
      await watcher.click();
      await expect(watcher).toHaveAttribute("aria-pressed", "false");
      const box = await p.locator(".bp-ink-layer").boundingBox();
      const x = box.x + box.width * 0.4,
        y = box.y + box.height * 0.4;
      async function line(i) {
        await p.mouse.move(x + i, y);
        await p.mouse.down();
        await p.mouse.move(x + 30 + i, y + 36, { steps: 6 });
        await p.mouse.up();
      }
      await line(0);
      await p.waitForTimeout(1400);
      expect(await count()).toBe(0);
      await watcher.click();
      await line(20);
      await line(40);
      const a = await expectFrame(1);
      expect(a.png).toMatch(/^iVBOR/);
      const status = p.locator(".bp-pen-feedback");
      await expect(status).toHaveAttribute("data-state", "checking");
      await p.mouse.move(x + 60, y);
      await p.mouse.down();
      await reply(a, "mistake");
      await expect(status).toHaveAttribute("data-state", "writing");
      await p.mouse.move(x + 90, y + 40);
      await p.mouse.up();
      const c = await expectFrame(2);
      await reply(c, "correct");
      await expect(status.locator(".katex")).toHaveCount(1);
      await expect(status).toHaveAttribute("data-state", "correct");
      await expect(p.locator("[data-author=user]")).toHaveCount(4);
      await line(80);
      const d = await expectFrame(3);
      await reply(d, null);
      await expect(status).toHaveAttribute("data-state", "failed");
      await button("Retry math check").click();
      const e = await expectFrame(4);
      await watcher.click();
      await reply(e, "mistake");
      await expect(status).toHaveCount(0);
      await button("Wipe ink").click();
      await expect(p.locator("[data-author=user]")).toHaveCount(0);
      await p.setViewportSize({ width: 750, height: 690 });
      await watcher.click();
      await expect(status).toHaveAttribute("data-state", "ready");
      await button("All blueprints").click();
      await expect(status).toHaveCount(0);
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS consent, debounce, stale handwriting, retry, transcript and wipe",
      );
    } finally {
      await b.close();
    }
  }
})();

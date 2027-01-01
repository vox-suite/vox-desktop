const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const p = await browser.newPage({
        viewport: { width: 1100, height: 800 },
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(5000);
      const button = (name) => p.getByRole("button", { name, exact: true });
      await p.goto(url + "/tests/blueprint-tutor.html");
      await button("Voice edits").click();
      await p.waitForFunction(() => window.contexts.at(-1)?.scene_v1);
      const op = {
        kind: "add",
        id: "transmission",
        label: "Rotation",
        note: "Two rotating shafts",
        scene: [
          ["gear", "source", 168, 115, 22, 6, 1],
          ["mesh", "driven", "source", 44, 0],
          ["move", 12, 34, [["box", 10, 25, 33, 9]]],
          ["spin", 5, 5, 120, [["line", 5, 5, 40, 40]]],
        ],
      };
      await p.evaluate(
        (op) =>
          window.deliver({
            reply: "Rotation",
            blueprint: {
              token: window.contexts.at(-1).token,
              operations: [op, { kind: "playback", ms: 8000, play: false }],
            },
          }),
        op,
      );
      const svg = p.locator(".bp-vector");
      await expect(svg).toBeVisible();
      const view = async (t) => {
        const panel = p.getByLabel("Scroll drawing", { exact: true });
        await panel.evaluate((el, y) => (el.scrollTop = y), t / 8);
        await expect(panel).toHaveAttribute("data-offset", String(t / 8));
        return svg
          .locator("[data-part]")
          .evaluateAll((els) => els.map((e) => e.getAttribute("transform")));
      };
      const start = await view(0);
      const middle = await view(4000);
      expect(middle[0]).toBe("rotate(180)");
      expect(await view(8000)).not.toEqual(start);
      expect(await view(4000)).toEqual(middle);
      await button("Sheet view").click();
      await expect(svg).toBeVisible();
      await p.emulateMedia({ reducedMotion: "reduce" });
      await button("Scroll view").click();
      expect(await view(3000)).toEqual(start);
      for (const theme of ["light", "dark"]) {
        for (const accent of ["red", "blue", "orange"]) {
          await p.evaluate(
            ({ theme, accent }) =>
              Object.assign(document.documentElement.dataset, {
                theme,
                accent,
              }),
            { theme, accent },
          );
          await p.setViewportSize({
            width: accent === "orange" ? 480 : 1100,
            height: 755,
          });
          await expect(svg).toBeInViewport();
        }
      }
      await p.reload();
      await button("Live tutor").click();
      await p.waitForFunction(() => window.contexts.at(-1)?.tutor);
      await p.emulateMedia({ reducedMotion: "no-preference" });
      await p.evaluate(
        (op) =>
          window.deliver({
            reply: op.note,
            lesson: { exercise: 1, total: 1 },
            blueprint: {
              token: window.contexts.at(-1).token,
              operations: [op],
            },
            tutor: "running",
          }),
        op,
      );
      await expect(svg).toBeVisible();
      const tick = (elapsed, held) =>
        p.evaluate(
          ({ elapsed, held }) =>
            window.deliver({
              type: "ink",
              id: "transmission",
              elapsed,
              held,
              duration: 8000,
            }),
          { elapsed, held },
        );
      await tick(2000, true);
      const input = svg.locator('[data-part="source"]');
      await expect(input).toHaveAttribute("transform", "rotate(90)");
      await tick(4000, false);
      await expect(input).toHaveAttribute("transform", "rotate(180)");
      // Eight wheels must leave enough space for all three lines of
      // each nameplate, even when the gear train is very wide.
      await p.reload();
      await button("Voice edits").click();
      await p.waitForFunction(() => window.contexts.at(-1)?.scene_v1);
      await p.evaluate(
        (op) =>
          window.deliver({
            reply: "Gear train",
            blueprint: {
              token: window.contexts.at(-1).token,
              operations: [op],
            },
          }),
        {
          ...op,
          scene: [
            ["gear", "A", 60, 160, 96, 4, 1],
            ...Array.from({ length: 7 }, (_, i) => [
              "mesh",
              String.fromCharCode(66 + i),
              String.fromCharCode(65 + i),
              96,
              0,
            ]),
          ],
        },
      );
      const names = svg.locator("[data-gear-label]");
      await expect(names).toHaveCount(8);
      const overlap = await names.evaluateAll((nodes) => {
        const boxes = nodes.map((node) => node.getBoundingClientRect());
        return boxes.some((a, i) =>
          boxes
            .slice(i + 1)
            .some(
              (b) =>
                a.left < b.right &&
                b.left < a.right &&
                a.top < b.bottom &&
                b.top < a.bottom,
            ),
        );
      });
      expect(overlap).toBe(false);
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS geometry, scrubbing, themes, reduced motion and tutor clock",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

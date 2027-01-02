const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1240, height: 860 },
      });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url + "/tests/blueprint-tutor.html");
      await page.getByRole("button", { name: "New blueprint" }).click();
      await page.waitForFunction(() => window.contexts.at(-1)?.motion_v1);
      const deliver = (packet) =>
        page.evaluate(
          (packet) =>
            window.deliver(
              packet.blueprint
                ? {
                    ...packet,
                    blueprint: {
                      ...packet.blueprint,
                      token: window.contexts.at(-1).token,
                    },
                  }
                : packet,
            ),
          packet,
        );
      const scene = [["section", "engine", "all"]];
      const op = {
        kind: "add",
        label: "Inside the cylinder",
        note: "The piston moves.",
        id: "motor",
        scene,
      };
      await deliver({
        tutor: "done",
        duration: 8000,
        lesson: { exercise: 1, total: 1 },
        reply: op.note,
        blueprint: { operations: [op] },
      });
      const svg = page.locator('[data-section="engine"]');
      const tick = (elapsed, flags) =>
        deliver({
          type: "ink",
          id: "motor",
          elapsed,
          duration: 8000,
          ...flags,
        });
      await tick(1000, { held: true, interrupted: true });
      await expect(svg).toHaveAttribute("data-phase", "Intake");
      await expect(page.locator(".bp-show")).toHaveCount(0);
      await tick(5000, { held: false });
      await expect(svg).toHaveAttribute("data-phase", "Power");
      await tick(8000, { done: true });
      const panel = page.locator(".bp-show");
      await expect(panel).toHaveAttribute("data-offset", "750");
      await expect(svg).toHaveAttribute("data-phase", "Exhaust");
      const seek = async (y) => {
        await panel.evaluate((el, y) => (el.scrollTop = y), y);
        await expect(panel).toHaveAttribute("data-offset", String(y));
      };
      await seek(90);
      await expect(svg).toHaveAttribute("data-phase", "Intake");
      await deliver({
        reply: "Follow the flow.",
        blueprint: {
          operations: [
            { ...op, id: "hot", scene: [["section", "cooling", "condenser"]] },
            {
              ...op,
              id: "cold",
              scene: [["section", "cooling", "evaporator"]],
            },
            {
              ...op,
              id: "path",
              scene: [
                [
                  "flow",
                  "air",
                  [
                    [5, 60],
                    [200, 60],
                    [240, 110],
                  ],
                ],
              ],
            },
            { ...op, id: "overview", scene: [["section", "cooling", "all"]] },
          ],
        },
      });
      const cooling = page.locator('[data-section="cooling"]');
      const frame = page.locator(".bp-stage-art");
      await expect(cooling).toHaveAttribute("data-phase", "condenser");
      expect(
        await cooling
          .locator("rect[x='-44']")
          .evaluate((el) => getComputedStyle(el).fill),
      ).not.toBe("none");
      for (const theme of ["light", "dark"])
        for (const accent of ["blue", "red", "orange"]) {
          await page.evaluate(
            (opts) => Object.assign(document.documentElement.dataset, opts),
            { theme, accent },
          );
          await page.setViewportSize({
            width: accent === "orange" ? 372 : 1240,
            height: 800,
          });
          await expect(cooling).toBeInViewport();
          await expect(page.locator(".bp-caption")).toBeInViewport();
          expect(
            await cooling.evaluate((el) => el.getScreenCTM().a * 14),
          ).toBeGreaterThan(10);
          expect(
            await cooling.evaluate(
              (el) =>
                el.getScreenCTM().toString() ===
                el.parentNode
                  .querySelector(".bp-ink-layer")
                  .getScreenCTM()
                  .toString(),
            ),
          ).toBe(true);
        }
      await expect
        .poll(() => frame.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(40);
      await seek(1500);
      await expect.poll(() => frame.evaluate((el) => el.scrollLeft)).toBe(0);
      const compressor = cooling.locator("[data-inlet]");
      await seek(1580);
      await expect(compressor).toHaveAttribute("data-inlet", "true");
      await seek(1845);
      await expect(compressor).toHaveAttribute("data-outlet", "true");
      await seek(2250);
      const flow = page.locator('[data-flow="air"] [stroke-dashoffset]');
      await expect(flow).toHaveAttribute("stroke-dashoffset", "0");
      await seek(2410);
      await expect(flow).not.toHaveAttribute("stroke-dashoffset", "0");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(flow).toHaveAttribute("stroke-dashoffset", "0");
      await seek(3000);
      await expect(cooling).toHaveAttribute("data-phase", "all");
      expect(
        await frame.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      const labels = cooling.locator('text[data-detail="false"]');
      await expect(labels).toHaveCount(4);
      expect(
        await labels.evaluateAll((nodes) =>
          nodes.every((el) => {
            const b = el.getBoundingClientRect(),
              root = el.ownerSVGElement.getBoundingClientRect();
            return b.left >= root.left && b.right <= root.right;
          }),
        ),
      ).toBe(true);
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS cross sections, voice handoff, motion, narrow focus and reduced motion",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

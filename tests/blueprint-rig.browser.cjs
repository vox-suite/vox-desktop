const { webkit, chromium, expect } = require("@playwright/test");
const base = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const browserType of [webkit, chromium]) {
    const b = await browserType.launch();
    try {
      const p = await b.newPage({ viewport: { width: 1260, height: 800 } });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(4500);
      await p.goto(base + "/tests/blueprint-tutor.html");
      await p.getByRole("button", { name: "New blueprint" }).click();
      await p.waitForFunction(() => window.contexts.at(-1)?.rig_v1);
      const deliver = (o) =>
        p.evaluate(
          (o) =>
            window.deliver(
              o.ops
                ? {
                    ...o,
                    blueprint: {
                      token: window.contexts.at(-1).token,
                      operations: o.ops,
                    },
                  }
                : o,
            ),
          o,
        );
      const groups = [
        [
          ["spring", "Load", 60, "none"],
          ["piston", "Piston", 60, "liquid"],
          ["valve", "Valve", 32, "liquid"],
          ["spray", "Mist", 78, "liquid"],
        ],
        [
          ["wave", "Signal", 48, "none"],
          ["coil", "Coil", 60, "current"],
        ],
        [
          ["duct", "Inlet", 96, "air"],
          ["stack", "Stages", 68, "air"],
          ["burner", "Heat", 70, "heat"],
          ["rotor", "Drive", 74, "heat"],
          ["duct", "Outlet", 110, "heat"],
        ],
      ];
      for (const [i, parts] of groups.entries()) {
        const id = "rig" + i,
          scene = [["rig", 2, parts]];
        const op = {
          kind: "add",
          label: "Working assembly",
          note: "Follow the flow.",
          scene,
          id,
        };
        await deliver({
          tutor: "done",
          duration: 8000,
          reply: op.note,
          lesson: { exercise: 1, total: 1 },
          ops: [op],
        });
        const root = p.locator(".bp-narrated [data-rig]");
        await expect(root.locator("[data-module]")).toHaveCount(parts.length);
        const tick = async (elapsed, flags = {}) => {
          await deliver({ type: "ink", id, elapsed, duration: 8000, ...flags });
          await p.evaluate(
            () =>
              new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(done)),
              ),
          );
        };
        const drawing = () => root.evaluate((el) => el.innerHTML);
        await tick(1600, { held: true, interrupted: true });
        const first = await drawing();
        await p.waitForTimeout(65);
        expect(await drawing()).toEqual(first);
        await tick(2500, { held: false });
        expect(await drawing()).not.toEqual(first);
        await tick(1600);
        expect(await drawing()).toEqual(first);
        for (const theme of ["dark", "light"]) {
          await p.evaluate(
            ({ theme, accent }) =>
              Object.assign(document.documentElement.dataset, {
                theme,
                accent,
              }),
            { theme, accent: ["red", "orange", "blue"][i] },
          );
          await p.setViewportSize({
            width: theme === "dark" ? 1260 : 480,
            height: 790,
          });
          await expect(root).toBeInViewport();
          await expect(p.locator(".bp-caption")).toBeInViewport();
          const matches = await root.evaluate((el) => {
            const svg = el.ownerSVGElement,
              layer = svg.parentElement.querySelector(".bp-ink-layer");
            return (
              svg.getAttribute("viewBox") === layer.getAttribute("viewBox") &&
              svg.getScreenCTM().toString() === layer.getScreenCTM().toString()
            );
          });
          expect(matches).toBe(true);
          const bounds = await root.evaluate((el) => {
            const frame = el.ownerSVGElement.getBoundingClientRect();
            return [...el.querySelectorAll("text")]
              .filter((t) => t.getClientRects().length)
              .map((t) => {
                const r = t.getBoundingClientRect();
                return (
                  r.top >= frame.top &&
                  r.bottom <= frame.bottom &&
                  r.left >= frame.left &&
                  r.right <= frame.right
                );
              });
          });
          expect(bounds.length).toBeGreaterThanOrEqual(parts.length);
          expect(bounds.every(Boolean)).toBe(true);
          if (i === 2) {
            await expect(root.locator('[data-coupling="shaft"]')).toHaveCount(
              1,
            );
            await expect(root.locator("[data-detail]").first()).toBeVisible({
              visible: theme === "dark",
            });
          }
        }
        await p.emulateMedia({ reducedMotion: "reduce" });
        await tick(3000);
        const reduced = await drawing();
        await tick(6000);
        expect(await drawing()).toEqual(reduced);
        await p.emulateMedia({ reducedMotion: "no-preference" });
        await tick(8000, { done: true });
        await expect(
          p.getByLabel("Scroll drawing", { exact: true }),
        ).toBeVisible();
      }
      expect(errors).toEqual([]);
      console.log(
        browserType.name(),
        "PASS three assemblies, hold, resume, reverse, reduced motion, theme and ink alignment",
      );
    } finally {
      await b.close();
    }
  }
})().catch((e) => {
  console.error(String(e).slice(0, 360));
  process.exitCode = 1;
});

const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const browserType of [webkit, chromium]) {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1000, height: 760 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url + "/tests/blueprint-tutor.html");
      const button = (name) => page.getByRole("button", { name, exact: true });
      const current = () => page.evaluate(() => window.contexts.at(-1));
      await button("Live tutor").click();
      await page.waitForFunction(() => window.contexts.at(-1)?.tutor);
      const { token } = await current();
      await page
        .getByLabel("Ask Vox to draw or edit")
        .fill("Teach integration");
      await button("Send to Vox").click();
      const receive = (token, reply, operations, tutor = "running") =>
        page.evaluate((p) => window.deliver(p), {
          blueprint: { token, operations },
          lesson: { exercise: 1, total: 8 },
          reply,
          tutor,
        });
      const note = "Let u be x squared.";
      await receive(token, note, [
        {
          kind: "add",
          id: "x",
          label: "Substitute",
          math: "u=x^2+\\frac{1}{2}x",
          note,
        },
      ]);
      await expect(page.locator(".katex")).toHaveCount(1);
      await expect(page.getByLabel("Select line 1")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect((await current()).selected).toEqual("x");
      const pen = page.locator(".bp-expression[data-written]");
      await expect(pen).toHaveCount(1);
      const tick = (elapsed, held = false, id = "x") =>
        page.evaluate((p) => window.deliver(p), {
          type: "ink",
          id,
          elapsed,
          duration: 5000,
          held,
        });
      await tick(1600, true);
      await expect
        .poll(async () => Number(await pen.getAttribute("data-written")))
        .toBeGreaterThan(0);
      const first = Number(await pen.getAttribute("data-written"));
      expect(first).toBeLessThan(
        Number(await pen.getAttribute("data-symbols")),
      );
      await tick(4000, true, "old");
      expect(Number(await pen.getAttribute("data-written"))).toBe(first);
      await tick(3650, true);
      await expect
        .poll(async () => Number(await pen.getAttribute("data-written")))
        .toBeGreaterThan(first);
      await expect(page.getByRole("status")).toContainText("Problem 1 of 8");
      await page.evaluate(() =>
        window.deliver({ type: "ink", id: "x", done: true }),
      );
      await expect(pen).toHaveCount(0);
      await button("Pause").click();
      const step = await current();
      await receive(step.token, "Use the chain rule.", [], "paused");
      await expect(page.getByText("Use the chain rule.")).toBeVisible();
      await button("Continue").click();
      expect(await page.evaluate(() => window.messages)).toEqual([
        "Teach integration",
        "Pause",
        "Continue",
      ]);
      await receive(token, "Stale step", [
        { kind: "add", id: "z", label: "Stale step", note: "Stale step" },
      ]);
      expect((await current()).total).toEqual(1);
      await receive(
        step.token,
        "Differentiate.",
        [
          {
            kind: "add",
            id: "y",
            label: "Differentiate",
            math: "du=2x\\,dx",
            note: "Differentiate.",
          },
        ],
        "done",
      );
      await expect(page.locator(".katex")).toHaveCount(2);
      await page.setViewportSize({ width: 530, height: 700 });
      await expect(button("End tutor")).toBeInViewport();
      await button("End tutor").click();
      await expect.poll(current).toBeNull();
      expect(errors).toEqual([]);
      console.log(
        browserType.name(),
        "PASS live tutor receipts, pause, question, resume, stale frames and exit",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

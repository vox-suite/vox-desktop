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
      await button("New blueprint").click();
      await button("Chat").click();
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
      await expect(page.getByLabel("Lesson progress")).toContainText(
        "Problem 1 of 8",
      );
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
      const second = await current();
      const timing = {
        words: [
          [0, 300],
          [500, 850],
          [930, 1240],
          [1280, 1500],
          [1600, 1800],
          [1900, 2100],
        ],
        cues: [
          ["x", 1, 2],
          ["2", 2, 3],
          ["―", 3, 4],
          ["2", 4, 5],
          ["C", 5, 6],
        ],
      };
      const reply = "Simplify. x squared over two C.";
      const send = (p) => page.evaluate((frame) => window.deliver(frame), p);
      await send({
        ...timing,
        reply,
        tutor: "running",
        lesson: { exercise: 2, total: 8 },
        blueprint: {
          token: second.token,
          operations: [
            {
              kind: "add",
              id: "fraction",
              math: "\\frac{x^2}{2}C",
              label: "Factor",
              note: reply,
            },
          ],
        },
      });
      await expect(pen).toHaveAttribute("data-sync", "words");
      await tick(480, true, "fraction");
      await expect(pen).toHaveAttribute("data-written", "0");
      await tick(1100, true, "fraction");
      await expect(pen).toHaveAttribute("data-written", "1");
      const frozen = await pen.innerHTML();
      const third = await current();
      await send({
        type: "ink",
        id: "fraction",
        elapsed: 1100,
        held: true,
        interrupted: true,
      });
      await receive(third.token, "An answer.", [], "paused");
      await expect(button("Continue")).toBeVisible();
      expect(await pen.innerHTML()).toEqual(frozen);
      await send({
        ...timing,
        reply,
        tutor: "running",
        lesson: { exercise: 2, total: 8 },
        resume: "fraction",
        offset: 1100,
        blueprint: { token: third.token, operations: [] },
      });
      await expect(button("Pause")).toBeVisible();
      expect(await pen.innerHTML()).toEqual(frozen);
      await tick(1540, true, "fraction");
      await expect(pen).toHaveAttribute("data-written", "3");
      expect((await current()).total).toBe(3);
      await send({
        reply: "x so y",
        tutor: "running",
        lesson: { exercise: 2, total: 8 },
        words: [
          [0, 300],
          [300, 600],
          [600, 900],
        ],
        cues: [
          ["x", 0, 1],
          ["⇒", 1, 2],
          ["y", 2, 3],
        ],
        blueprint: {
          token: third.token,
          operations: [
            {
              kind: "add",
              id: "implication",
              math: "x \\implies y",
              label: "Therefore",
              note: "x so y",
            },
          ],
        },
      });
      await expect(page.locator('.bp-line[aria-current="true"] h2')).toHaveText(
        "Therefore",
      );
      await expect(pen).toHaveAttribute("data-sync", "words");
      await tick(630, true, "implication");
      await expect(pen).toHaveAttribute("data-written", "2");
      for (const separator of [",", ";"]) {
        const values = "x" + separator + " y.";
        await send({
          reply: values,
          tutor: "running",
          lesson: { exercise: 2, total: 8 },
          words: [
            [0, 300],
            [500, 700],
          ],
          cues: [
            ["x", 0, 1],
            ["y", 1, 2],
          ],
          blueprint: {
            token: (await current()).token,
            operations: [
              {
                kind: "add",
                id: "pair" + separator.charCodeAt(0),
                math: "x" + separator + "y",
                label: "Pair" + separator,
                note: values,
              },
            ],
          },
        });
        await expect(
          page.locator('.bp-line[aria-current="true"] h2'),
        ).toHaveText("Pair" + separator);
        await expect(pen).toHaveAttribute("data-sync", "words");
        await tick(380, true, "pair" + separator.charCodeAt(0));
        await expect(pen).toHaveAttribute("data-written", "2");
      }
      for (const theme of ["dark", "light"])
        for (const accent of ["blue", "orange", "red"]) {
          const colors = await page.evaluate(
            ([theme, accent]) => {
              Object.assign(document.documentElement.dataset, {
                theme,
                accent,
              });
              const sheet = document.querySelector(".bp-sheet");
              const active = document.querySelector(
                '.bp-line[aria-current="true"]',
              );
              const probe = document.createElement("div");
              sheet.append(probe);
              const resolved = (key) => {
                probe.style.color = "var(--vox-" + key + ")";
                return getComputedStyle(probe).color;
              };
              const result = {
                page: resolved("background"),
                sheet: getComputedStyle(sheet).backgroundColor,
                ink: getComputedStyle(sheet).color,
                text: resolved("text"),
                accent: resolved("action"),
                rail: getComputedStyle(active, "::before").backgroundColor,
              };
              probe.remove();
              return result;
            },
            [theme, accent],
          );
          expect(colors.sheet).toBe(colors.page);
          expect(colors.text).toBe(colors.ink);
          expect(colors.rail).toBe(colors.accent);
        }
      await page.setViewportSize({ width: 530, height: 700 });
      await expect(button("All blueprints")).toBeInViewport();
      await button("All blueprints").click();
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

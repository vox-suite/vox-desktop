const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
const fs = require("node:fs");
const shots = process.env.BLUEPRINT_SCREENSHOTS;
(async () => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1380, height: 982 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(4600);
      const btn = (name) => page.getByRole("button", { name, exact: true });
      const snap = async (name) => {
        if (shots)
          await page.screenshot({
            path: shots + "/" + engine.name() + "-" + name + ".png",
          });
      };
      const sample = process.env.BLUEPRINT_DRAWING
        ? JSON.parse(fs.readFileSync(process.env.BLUEPRINT_DRAWING)).steps.map(
            ({ id, label, note, sketch }) => ({
              kind: "add",
              id,
              label,
              note,
              sketch,
            }),
          )
        : [
            ...[1, 2, 3].map((i) => ({
              kind: "add",
              id: "rule" + i,
              label: "Principle " + i,
              note: "Follow the energy as it moves between the two systems.",
            })),
            {
              kind: "add",
              id: "drawing",
              label: "Energy transfer",
              note: "The arrow shows the transfer.",
              sketch: [
                [
                  [120, 120],
                  [480, 120],
                ],
                [
                  [450, 95],
                  [480, 120],
                  [450, 145],
                ],
              ],
            },
          ];
      await page.goto(url + "/screenshots.html?screen=blueprint");
      await btn("New blueprint").click();
      await btn("Chat").click();
      await page.evaluate(async () => {
        const { platform } = await import("/src/platform/index.ts");
        const port = platform().http,
          saved = port.request.bind(port);
        port.request = (r) =>
          r.path.endsWith("/agent/blueprint")
            ? new Promise((resolve, reject) => {
                window.finishReply = (operations, reply) => {
                  window.finishReply = null;
                  if (!operations) reject(Error("offline"));
                  else
                    resolve({
                      reply,
                      blueprint: { token: r.body.blueprint.token, operations },
                    });
                };
              })
            : saved(r);
        document.documentElement.dataset.theme = "dark";
      });
      const field = page.getByLabel("Ask Vox to draw or edit");
      const pending = page.locator(".bp-generating");
      const ask = async (text) => {
        await field.fill(text);
        await field.press("Enter");
        await expect(pending).toBeVisible();
        await expect(page.locator(".bp-typing")).toBeVisible();
      };
      const finish = async (ops, summary) => {
        await page.evaluate(
          ([ops, text]) => window.finishReply(ops, text),
          [ops, summary],
        );
        await expect(pending).toHaveCount(0);
      };
      await ask("Explain the three principles.");
      await finish(
        [...sample.slice(0, 3), { kind: "playback", ms: 3000 }],
        "Here are the three steps.",
      );
      const title = page.locator(".bp-stage-title h2"),
        art = page.locator(".bp-stage-art .bp-engine");
      await expect(title).toHaveText(sample[0].label);
      await expect(page.locator(".bp-show h2")).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      const centered = async () => {
        const [dy, dx] = await page.evaluate(() => {
          const box = (q) => document.querySelector(q).getBoundingClientRect();
          const stage = box(".bp-show"),
            heading = box(".bp-stage-title"),
            caption = box(".bp-caption");
          return [
            (heading.top + caption.bottom - stage.top - stage.bottom) / 2,
            (heading.left + heading.right - stage.left - stage.right) / 2,
          ];
        });
        expect(Math.abs(dy)).toBeLessThan(14);
        expect(Math.abs(dx)).toBeLessThan(8);
      };
      await centered();
      await snap("text");
      await ask("Can you visualize them?");
      await snap("waiting");
      await btn("Close chat").click();
      await expect(pending).toBeVisible();
      await finish(
        [sample[3], { kind: "playback", ms: 3000 }],
        "Here is the drawing.",
      );
      await expect(title).toHaveText(sample[3].label);
      await expect(art).toBeInViewport();
      await btn("Chat").click();
      await centered();
      await snap("drawing");
      const scenes = process.env.BLUEPRINT_SCENES
        ? JSON.parse(fs.readFileSync(process.env.BLUEPRINT_SCENES)).blueprint
            .operations
        : [
            {
              kind: "edit",
              id: sample[1].id,
              label: "Transfer",
              scene: [
                ["box", 100, 80, 140, 160],
                ["arrow", 240, 160, 380, 160],
                ["text", 160, 160, "Heat"],
              ],
              note: "Heat flows out of the system.",
            },
          ];
      await ask("Add labels.");
      await finish(scenes, "Here are the labels.");
      await expect(title).toHaveText(scenes[0].label);
      await expect(page.locator(".bp-stage .bp-vector")).toBeInViewport();
      for (const [width, height] of [
        [1520, 1250],
        [740, 690],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(330);
        await centered();
        await snap("scene" + width);
        await page.evaluate(
          () => (document.documentElement.dataset.theme = "light"),
        );
      }
      await ask("Explain the arrows");
      await finish(null, "");
      await expect(page.getByText(/Couldn’t reach Vox/)).toBeVisible();
      await expect(art).toBeInViewport();
      await ask("Keep the equation with the drawing.");
      await finish(
        [{ ...sample[3], kind: "edit", math: "Q-W=\\Delta U" }],
        "Equation added.",
      );
      await expect(page.locator(".bp-stage .katex")).toBeInViewport();
      await expect(art).toBeInViewport();

      await page.goto(url + "/tests/blueprint-tutor.html");
      await btn("New blueprint").click();
      await btn("Chat").click();
      await page.waitForFunction(() => window.contexts.at(-1)?.tutor);
      const deliver = async (operations, tutor, token) =>
        page.evaluate(
          ({ operations, tutor, token }) =>
            window.deliver({
              reply: "Voice reply",
              tutor,
              blueprint: {
                token: token ?? window.contexts.at(-1).token,
                operations,
              },
              lesson: { exercise: 1, total: 1 },
              duration: 3000,
            }),
          { operations, tutor, token },
        );
      await ask("Sketch a diagram");
      await field.fill("Another question");
      await expect(btn("Send to Vox")).toBeDisabled();
      await field.press("Enter");
      expect(await page.evaluate(() => window.messages)).toEqual([
        "Sketch a diagram",
      ]);
      await deliver([], null, "00000000-0000-4000-8000-000000000000");
      await expect(pending).toBeVisible();
      await deliver([{ kind: "invalid" }]);
      await expect(pending).toHaveCount(0);
      await expect(
        page.getByText(/Blueprint edits are unavailable/),
      ).toBeVisible();
      await ask("Sketch a diagram");
      await deliver([sample[3]]);
      await expect(art).toBeInViewport();
      await page.evaluate(() =>
        window.deliver({
          type: "blueprint_transcript",
          text: "Explain this",
          token: window.contexts.at(-1).token,
          sheet_session: window.contexts.at(-1).sheet_session,
        }),
      );
      await expect(pending).toBeVisible();
      await deliver(
        [
          {
            kind: "add",
            id: "lesson",
            label: "Next step",
            note: "Voice reply",
          },
        ],
        "running",
      );
      await expect(pending).toHaveCount(0);
      await page.evaluate(() =>
        window.deliver({
          type: "ink",
          id: "lesson",
          done: true,
          elapsed: 3000,
        }),
      );
      await expect(page.locator(".bp-show")).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Next step" }),
      ).toBeInViewport();
      await expect(page.getByLabel("Select line 2")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS generation, chat closed, sketch focus, scene edit, centered text and diagram, error recovery",
      );
    } finally {
      await browser.close();
    }
  }
})();

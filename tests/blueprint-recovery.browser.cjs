const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const docs = new Map(),
        positions = new Map(),
        errors = [];
      let fail = false;
      async function launch() {
        const p = await browser.newPage({
          viewport: { width: 1160, height: 780 },
        });
        p.setDefaultTimeout(5000);
        p.on("pageerror", (e) => errors.push(e.message));
        await p.exposeFunction("testRecovery", async (op, id, value) => {
          switch (op) {
            case "list":
              return Array.from(docs, ([id, { header }]) => ({
                id,
                ...header,
              }));
            case "open":
              return { data: docs.get(id).data, position: positions.get(id) };
            case "save":
              if (fail) throw Error("disk full");
              docs.set(id, value);
              break;
            case "position":
              positions.set(id, value);
              break;
          }
        });
        await p.goto(url + "/tests/blueprint-tutor.html");
        return p;
      }
      let page = await launch();
      const button = (name) => page.getByRole("button", { name, exact: true });
      const menu = async (name) => {
        if (await button("All blueprints").count())
          await button("All blueprints").click();
        await page
          .getByRole("button", { name: new RegExp(name) })
          .first()
          .click();
      };
      const current = () => page.evaluate(() => window.contexts.at(-1));
      const send = (packet) =>
        page.evaluate((packet) => window.deliver(packet), packet);
      const pen = () => page.locator(".bp-expression[data-written]");
      const input = () => page.getByLabel("Ask Vox to draw or edit");
      await button("New blueprint").click();
      await button("Chat").click();
      await page.waitForFunction(() => window.contexts.at(-1)?.tutor);
      const { token, sheet_session } = await current();
      await send({
        type: "blueprint_transcript",
        token,
        sheet_session,
        text: "Can you teach me integration?",
      });
      const reply = "Use the power rule.";
      const mark = {
        lesson: { exercise: 3, total: 8 },
        duration: 8000,
        tutor: "running",
        reply,
      };
      const ticket = "q".repeat(160000);
      await send({
        ...mark,
        checkpoint: ticket,
        blueprint: {
          token,
          operations: [
            {
              kind: "add",
              label: "Power rule",
              id: "row",
              math: "x^2+2x+1",
              note: reply,
            },
          ],
        },
      });
      await send({
        type: "ink",
        id: "row",
        elapsed: 3460,
        duration: 8000,
        held: true,
        interrupted: true,
      });
      await send({
        tutor: "paused",
        lesson: mark.lesson,
        reply: "The exponent increases by one.",
        blueprint: { token: (await current()).token, operations: [] },
      });
      await input().fill("What about a negative exponent?");
      const written = await pen().getAttribute("data-written");
      await expect.poll(() => [...positions.values()][0]?.elapsed).toBe(3460);
      const first = [...docs.keys()][0];
      expect(docs.get(first).data.mark.ticket.length).toBe(ticket.length);
      await menu("New blueprint");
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
      const view = () => page.getByLabel("Scroll drawing", { exact: true });
      await view().evaluate((el) => {
        el.scrollTop = 534;
      });
      await expect
        .poll(() =>
          [...positions.values()].some((p) => p.slide?.offset === 534),
        )
        .toBeTruthy();
      await page.close();
      page = await launch();
      await menu("Four-stroke");
      await expect(view()).toHaveAttribute("data-offset", "534");
      await expect(view().locator("h2")).toContainText("Piston rings");
      await menu("Power rule");
      await button("Chat").click();
      await expect(input()).toHaveValue("What about a negative exponent?");
      await expect(
        page.getByText("Can you teach me integration?", { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByText("The exponent increases by one.", { exact: false }),
      ).toBeVisible();
      await expect(pen()).toHaveAttribute("data-written", written);
      await expect(button("Continue")).toBeVisible();
      await expect(page.getByLabel("Lesson progress")).toContainText(
        "Problem 3 of 8",
      );
      const ctx = await current();
      expect(ctx.restore.elapsed).toBe(3460);
      expect(ctx.restore.ticket === ticket).toBeTruthy();
      expect(ctx.sheet_session).toBe(sheet_session);
      expect(ctx.token).not.toBe(token);
      expect(ctx.recent[0]).toEqual(["user", "Can you teach me integration?"]);
      expect(ctx.steps).toHaveLength(1);
      await button("Continue").click();
      expect(await page.evaluate(() => window.messages)).toEqual(["Continue"]);
      await send({
        ...mark,
        offset: 3460,
        resume: "row",
        blueprint: { token: ctx.token, operations: [] },
      });
      await send({
        type: "ink",
        id: "row",
        elapsed: 6150,
        duration: 8000,
        held: true,
      });
      await expect.poll(() => Number(positions.get(first).elapsed)).toBe(6150);
      expect(docs.get(first).data.messages).toHaveLength(3);
      await expect
        .poll(async () => Number(await pen().getAttribute("data-written")))
        .toBeGreaterThan(Number(written));
      fail = true;
      await send({
        type: "blueprint_transcript",
        token: ctx.token,
        sheet_session,
        text: "Why?",
      });
      await expect(page.getByRole("alert")).toContainText(/couldn’t save/i);
      fail = false;
      await button("Retry").click();
      await expect(page.getByRole("alert")).toHaveCount(0);
      await button("All blueprints").click();
      await page.close();
      page = await launch();
      await menu("Power rule");
      await button("Chat").click();
      await expect(page.getByText("Why?", { exact: false })).toBeVisible();
      expect(errors).toEqual([]);
      console.log(
        engine.name(),
        "PASS cold start, multiple sheets, transcript, exact pen, resume, disk retry and return to library",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

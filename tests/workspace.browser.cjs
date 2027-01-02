const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
async function shell(browser, width = 1200, height = 760) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => console.error("pageerror", e.message));
  await page.addInitScript(() => {
    let api;
    const handlers = new Map(),
      listeners = new Map();
    let counter = 1;
    window.contexts = [];
    window.packet = (event, payload) => {
      for (const [id, name] of listeners)
        if (name === event) handlers.get(id)?.({ event, payload, id });
    };
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      get: () => api,
      set: (raw) => {
        const invoke = raw.invoke;
        api = {
          ...raw,
          transformCallback(fn) {
            handlers.set(++counter, fn);
            return counter;
          },
          async invoke(cmd, args) {
            if (cmd === "plugin:event|listen") {
              listeners.set(args.handler, args.event);
              return args.handler;
            }
            if (cmd === "plugin:event|unlisten") {
              listeners.delete(args.eventId);
              return;
            }
            if (cmd === "set_blueprint_context") {
              window.contexts.push(args.context);
              await window.forward?.(args.context);
              return;
            }
            return invoke(cmd, args);
          },
        };
      },
    });
    window.listening = () =>
      Array.from(listeners.values()).includes("vox-workspace");
  });
  await page.goto(url + "/screenshots.html?screen=voice");
  await page.waitForFunction(() => window.listening());
  return page;
}
module.exports = { shell };
if (require.main === module)
  (async () => {
    const browser = await (
      process.env.BLUEPRINT_WEBKIT ? webkit : chromium
    ).launch();
    try {
      const page = await shell(browser);
      const send = (pageName, subject = "", mode = "auto", aliases) =>
        page.evaluate(
          ([page, subject, mode, aliases]) =>
            window.packet("vox-workspace", {
              type: "workspace",
              page,
              subject,
              mode,
              aliases,
              id: crypto.randomUUID(),
            }),
          [pageName, subject, mode, aliases],
        );
      const shot = async (label) => {
        if (process.env.BLUEPRINT_SCREENSHOTS)
          await page.screenshot({
            path: process.env.BLUEPRINT_SCREENSHOTS + "/" + label + ".png",
          });
      };
      await send("blueprint", "Integrals");
      await page.waitForFunction(() => window.contexts.some((c) => c?.handoff));
      const first = await page.evaluate(() =>
        window.contexts.find((c) => c?.handoff),
      );
      expect(first.title).toBe("Integrals");
      await page.evaluate((c) => {
        window.packet("vox-blueprint", {
          type: "blueprint_transcript",
          token: c.token,
          sheet_session: c.sheet_session,
          text: "Teach me integrals",
        });
        window.packet("vox-blueprint", {
          type: "blueprint",
          reply: "Area under the curve",
          blueprint: {
            token: c.token,
            operations: [
              {
                kind: "add",
                id: "one",
                label: "Area under a curve",
                math: "\\int_0^1 x\\,dx",
              },
            ],
          },
        });
      }, first);
      await expect(page.locator(".bp-expression").first()).toBeVisible();
      await expect(page.locator('[aria-label="Saved to cloud"]')).toBeVisible();
      await shot("board");
      await send("timeline");
      await expect(page.locator(".bp-page")).toHaveCount(0);
      await send("blueprint", "Continue my integration lesson", "existing");
      await expect(page.locator(".bp-expression").first()).toBeVisible();
      const second = await page.evaluate(() =>
        window.contexts.filter((c) => c?.handoff).at(-1),
      );
      expect(second.sheet_session).toBe(first.sheet_session);
      expect(second.total).toBe(1);
      await page.setViewportSize({ width: 880, height: 670 });
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      await expect(page.getByText("Teach me integrals")).toBeVisible();
      await page.waitForTimeout(400);
      await shot("narrow");
      await send("timeline");
      await expect(page.locator(".bp-page")).toHaveCount(0);
      await send("blueprint", "Area under a curve", "auto", ["Integrals"]);
      await page.waitForFunction(
        () => window.contexts.filter((c) => c?.handoff).length === 3,
      );
      expect(
        await page.evaluate(
          () => window.contexts.filter((c) => c?.handoff).at(-1).sheet_session,
        ),
      ).toBe(first.sheet_session);
      await send("blueprint", "Integrals", "new", ["Integrals"]);
      await page.waitForFunction(
        () => window.contexts.filter((c) => c?.handoff).length === 4,
      );
      expect(
        await page.evaluate(
          () => window.contexts.filter((c) => c?.handoff).at(-1).sheet_session,
        ),
      ).not.toBe(first.sheet_session);
      await send("blueprint", "Missing", "existing");
      await expect(
        page.getByText("Choose a saved blueprint to continue."),
      ).toBeVisible();
      for (const pageName of ["tasks", "meetings", "connections", "agent"]) {
        await send(pageName);
        await page.waitForTimeout(340);
        await shot(pageName);
        await expect(page.locator(".bp-page")).toHaveCount(0);
      }
      console.log(
        "PASS voice opens, edits, switches, resumes, creates, and handles missing sheets",
      );
    } finally {
      await browser.close();
    }
  })();

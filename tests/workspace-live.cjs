// Requires a signed-in Mac and explicit --live. Use with the local screenshot
// dev server. The real authenticated voice path never receives fixture identity.
const { shell } = require("./workspace.browser.cjs");
const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const { join, isAbsolute } = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const readline = require("node:readline");
const dir = process.env.VOX_WORKSPACE_DIR;
if (!isAbsolute(dir) || !process.argv.includes("--live") || fs.existsSync(dir))
  throw Error("Set a fresh absolute VOX_WORKSPACE_DIR and pass --live");
fs.mkdirSync(dir, { mode: 0o700 });
const prompt =
  process.env.VOX_TEST_QUESTION ||
  "Can you teach me how a jet engine works? Keep the explanation short.";
execFileSync("say", [
  "-v",
  "Samantha",
  "-r",
  "168",
  "-o",
  join(dir, "start.aiff"),
  prompt,
]);
execFileSync("afconvert", [
  "-f",
  "WAVE",
  "-d",
  "LEI16@16000",
  "-c",
  "1",
  join(dir, "start.aiff"),
  join(dir, "start.wav"),
]);
(async () => {
  const browser = await chromium.launch();
  let run,
    active = false;
  try {
    const page = await shell(browser, 1280, 800);
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    const existing = process.env.VOX_TEST_EXISTING;
    if (existing) {
      await page.evaluate((title) => {
        sessionStorage.setItem(
          "fixture.blueprints",
          JSON.stringify([
            {
              id: crypto.randomUUID(),
              updated: new Date().toISOString(),
              revision: 1,
              document: {
                drawing: {
                  title,
                  links: [],
                  steps: [
                    {
                      id: "earlier",
                      label: "Area under a curve",
                      x: 0,
                      y: 0,
                      math: "\\int_0^1 x\\,dx",
                    },
                  ],
                },
                answers: [],
                messages: [
                  { from: "user", text: "Explain the area under a curve." },
                ],
              },
            },
          ]),
        );
      }, existing);
    }
    await page.exposeFunction("forward", (c) => {
      if (run?.stdin.writable) run.stdin.write(JSON.stringify(c) + "\n");
    });
    const events = [],
      shots = [];
    let base = 0;
    const capture = async () => {
      while (active) {
        const at = Date.now() - base;
        await page.screenshot({
          path: join(dir, shots.length + ".jpg"),
          quality: 92,
        });
        shots.push(at);
        await page.waitForTimeout(54);
      }
    };
    const cmd = process.env.VOX_TEST_BIN;
    run = spawn(
      cmd || "cargo",
      cmd
        ? ["live_workspace", "--ignored", "--nocapture"]
        : [
            "test",
            "--locked",
            "-p",
            "vox-desktop",
            "--lib",
            "live_workspace",
            "--",
            "--ignored",
            "--nocapture",
          ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    const result = new Promise((resolve) => run.on("exit", resolve));
    let record;
    for await (const line of readline.createInterface({ input: run.stdout })) {
      if (!line.startsWith("LESSON ")) {
        console.log(line.slice(0, 180));
        continue;
      }
      const ev = JSON.parse(line.slice(7));
      events.push(ev);
      if (ev.event === "caller") {
        base = Date.now() - ev.ms;
        active = true;
        record = capture();
      }
      if (ev.event !== "ink")
        console.log(
          ev.ms,
          ev.event,
          ev.problem,
          ev.event === "workspace" || ev.event === "tts"
            ? ev.data
            : ev.event === "frame"
              ? ev.data.reply
              : "",
        );
      if (["workspace", "frame", "transcript", "ink"].includes(ev.event)) {
        await page.evaluate(
          (e) =>
            window.packet(
              e.event === "workspace" ? "vox-workspace" : "vox-blueprint",
              e.data,
            ),
          ev,
        );
      }
    }
    await page.waitForTimeout(650);
    active = false;
    await record;
    fs.writeFileSync(
      join(dir, "timing.json"),
      JSON.stringify({ events, shots, prompt }),
    );
    if ((await result) !== 0) throw Error("Voice run failed");
    await page.locator('[aria-label="All blueprints"]').waitFor();
    const saved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("fixture.blueprints") || "[]"),
    );
    if (!saved[0]?.document.drawing.steps.length)
      throw Error("No steps rendered");
    if (
      existing &&
      (saved.length !== 1 ||
        !events.some(
          (e) => e.event === "receipt" && e.data?.handoff && e.data.lines === 1,
        ))
    )
      throw Error("Existing sheet did not resume");
    console.log("Rendered", saved[0].document.drawing.steps.length, "steps");
  } finally {
    active = false;
    run?.kill();
    await browser.close();
  }
})();

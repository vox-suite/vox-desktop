const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 780 },
      reducedMotion: "reduce",
    });
    await page.addInitScript(() => {
      window.entries = [];
      window.addEventListener("fixture-kram", (event) =>
        window.entries.push(event.detail),
      );
    });
    await page.goto(
      (process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432") +
        "/screenshots.html?screen=briefing",
      { waitUntil: "domcontentloaded" },
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click({ timeout: 6000 });
    const dialog = page.getByRole("dialog", { name: "Kram" });
    const submit = async (expected) => {
      await click("Record");
      await expect(
        page.getByRole("status").filter({ hasText: "Recorded" }),
      ).toBeVisible();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.entries.at(-1))).toMatchObject(
        expected,
      );
    };
    await click("Kram");
    await click("Finished");
    await expect(button("Record")).toBeDisabled();
    await page.getByLabel("Book title").fill("Dune");
    await click("Pages");
    await page.getByRole("textbox", { name: "Amount" }).fill("135");
    await click("Add a why");
    await page.getByLabel("Why it matters").fill("Breathe");
    await submit({
      kind: "reading.pages",
      book: "Dune",
      amount: 135,
      unit: "page",
      why: "Breathe",
    });
    await page.setViewportSize({ width: 400, height: 740 });
    await page.emulateMedia({ colorScheme: "dark" });
    await click("Kram");
    await expect(page.getByLabel("Book title")).toHaveValue("");
    await click("Push-ups");
    await click("20");
    await submit({ kind: "pushups", amount: 20, unit: "rep" });
    await click("Kram");
    await click("Other");
    await click("Amount");
    await page.getByLabel("What did you do?").fill("Jog");
    await page.getByRole("textbox", { name: "Amount" }).fill("3.5");
    await page.getByLabel("Unit", { exact: true }).fill("km");
    await submit({
      kind: "custom.amount",
      amount: 3.5,
      unit: "km",
      activity: "Jog",
    });
    await click("Kram");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(
      await page.evaluate(
        () => new Set(window.entries.map((x) => x.operation_id)).size,
      ),
    ).toBe(3);
    console.log("PASS Kram capture and reset");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

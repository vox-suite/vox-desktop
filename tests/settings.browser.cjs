const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1320, height: 940 },
      colorScheme: "dark",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/screenshots.html?screen=settings");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const mode = (name) =>
      page
        .getByRole("group", { name: "Theme", exact: true })
        .getByRole("radio", { name });
    const toggle = page.getByRole("switch", {
      name: "Automatically record meetings",
    });
    await expect(toggle).toHaveCount(0);
    await expect(
      page.getByText("Meeting recording", { exact: true }),
    ).toHaveCount(0);
    await expect(button("Record meeting")).toHaveCount(0);
    await expect(page.locator(".settings-preview video")).toHaveCount(0);
    await mode("Auto").focus();
    await page.keyboard.press("ArrowRight");
    await expect(mode("Light")).toBeChecked();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByText("Auto", { exact: true }).click();
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await expect(mode("Auto")).toBeChecked();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.locator(".settings-preview").first().hover();
    await expect(page.locator(".settings-mini-orbit").first()).toHaveCSS(
      "animation-name",
      "none",
    );
    await button("Change number").click();
    await expect(page.getByLabel("New phone number")).toBeVisible();
    await button("Cancel").click();
    for (const width of [1360, 780, 620, 470]) {
      await page.setViewportSize({ width, height: 820 });
      expect(
        await page
          .locator(".settings-body")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await page.goto(url + "/screenshots.html?screen=meetings");
    await expect(button("Ask Vox")).toBeVisible();
    await expect(button("Recording controls")).toHaveCount(0);
    await expect(toggle).toHaveCount(0);
    await expect(button("Stop recording")).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log(
      "PASS Settings appearance, phone controls, compact layout and no recording settings",
    );
  } finally {
    await browser.close();
  }
})();

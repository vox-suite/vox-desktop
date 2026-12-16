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
    await page.goto(
      url + "/screenshots.html?screen=settings&failRecordingLoad",
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    const mode = (name) =>
      page
        .getByRole("group", { name: "Theme", exact: true })
        .getByRole("radio", { name });
    const source = (name) => page.getByRole("checkbox", { name });
    const toggle = page.getByRole("switch", {
      name: "Automatically record meetings",
    });
    await button("Retry").click({ timeout: 5000 });
    await expect(toggle).toBeChecked();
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
    await button("Skip next detected call").click();
    await expect(page.getByText(/Vox will skip/)).toBeVisible();
    await button("Cancel skip").click();
    await page.getByText("Zoom", { exact: true }).click();
    await page.getByText("Slack huddles", { exact: true }).click();
    await expect(source("Supported browsers")).toBeDisabled();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(button("Skip next detected call")).toHaveCount(0);
    await toggle.click();
    await expect(source("Zoom")).not.toBeChecked();
    await expect(source("Supported browsers")).toBeChecked();
    await page.getByText("Transcripts and recaps").click();
    await expect(page.getByText(/Roman Hinglish/)).toBeVisible();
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
    expect(errors).toEqual([]);
    console.log(
      "PASS Settings appearance, retry, recording sources, skip, phone controls and compact layout",
    );
  } finally {
    await browser.close();
  }
})();

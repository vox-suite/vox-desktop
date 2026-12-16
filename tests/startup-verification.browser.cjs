const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
(async () => {
  const browser = await chromium.launch({
    args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 800 },
      colorScheme: "light",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let releaseStyle;
    const styleGate = new Promise((resolve) => {
      releaseStyle = resolve;
    });
    await page.route(
      "https://tiles.openfreemap.org/styles/dark",
      async (route) => {
        await styleGate;
        await route.continue();
      },
    );
    await page.goto(
      `${process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432"}/screenshots.html?screen=verification`,
    );
    // The development fixture handles both requests locally.
    const verification = page.getByRole("heading", {
      name: /Verify your phone number/,
    });
    await expect(verification).toBeVisible();
    await expect(page.locator(".vox-map-host")).toHaveCount(0);
    await page.getByLabel("Account phone number").fill("+14155550123");
    await page.getByRole("button", { name: "Send verification code" }).click();
    await page.getByLabel(/Code sent to/).fill("123456");
    await page.getByRole("button", { name: "Verify code" }).click();
    await expect(
      page.getByRole("button", { name: "Home", exact: true }),
    ).toBeVisible();
    await expect(verification).toHaveCount(0);
    const map = page.locator(".vox-map-host");
    await expect(map.locator("canvas")).toBeAttached();
    await expect(map).toHaveAttribute("data-ready", "false");
    await expect(map.locator("canvas")).toHaveCSS("visibility", "hidden");
    const color = await map.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    if (color === "rgb(0, 0, 0)")
      throw Error("Light startup has a black background");
    releaseStyle();
    await expect(map).toHaveAttribute("data-ready", "true", { timeout: 45000 });
    await expect(map.locator("canvas")).toHaveCSS("visibility", "visible");
    await page.evaluate(() => {
      const bridge = window.__TAURI_INTERNALS__;
      const invoke = bridge.invoke;
      window.homeCalls = 0;
      bridge.invoke = (command, ...args) => {
        if (command === "start_call") window.homeCalls++;
        return invoke(command, ...args);
      };
    });
    await page
      .getByRole("button", { name: "Zoom in", exact: true })
      .press("Enter");
    expect(await page.evaluate(() => window.homeCalls)).toBe(0);
    const shortcuts = page.getByRole("navigation", { name: "Home shortcuts" });
    await shortcuts.getByText("Product planning").click({ timeout: 5000 });
    await expect(
      page.getByRole("heading", { name: "Product planning" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
    console.log(
      "PASS: verified accounts enter Home; the map reveals after themed render",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

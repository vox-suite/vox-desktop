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

const { chromium, expect } = require("@playwright/test");

(async () => {
  const browser = await chromium.launch({
    args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      reducedMotion: "reduce",
      timezoneId: "UTC",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const base = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
    await page.clock.install({ time: new Date("2027-01-02T20:58:00Z") });
    await page.goto(base + "/screenshots.html?screen=briefing");
    const button = page.getByRole("button", { name: "Show flights" });
    await expect(button).toBeVisible({ timeout: 30000 });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    const heading = page.locator(".home-clock h1");
    const before = await heading.innerText();
    await page.clock.fastForward(125000);
    await expect(heading).not.toHaveText(before);
    await page.evaluate(() => {
      const original = window.__TAURI_INTERNALS__.invoke;
      window.flightQueries = [];
      window.routeQueries = [];
      window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
        if (cmd === "home_flight_route") {
          window.routeQueries.push(args);
          if (args.callsign === "OTHER2") return null;
          if (window.routeQueries.length === 2) throw new Error("offline");
          return {
            airline: { name: "Example Airways" },
            origin: { iata_code: "LHR", municipality: "London" },
            destination: { iata_code: "JFK", municipality: "New York" },
          };
        }
        if (cmd !== "home_flights") return original(cmd, args);
        window.flightQueries.push(args);
        if (window.flightQueries.length === 3) throw new Error("offline");
        if (window.flightQueries.length === 4)
          return { now: Date.now(), ac: [] };
        if (window.flightQueries.length === 5) return { retryAfter: 3600 };
        const plane = {
          hex: "a",
          flight: "TEST101",
          lat: 37.4161,
          lon: -122.0785,
          t: "A320",
          track: 120,
          gs: 240,
          alt_baro: window.flightQueries.length === 1 ? 8500 : 9200,
          seen_pos: 0,
        };
        return {
          now: Date.now(),
          ac: [
            plane,
            {
              ...plane,
              hex: "b",
              flight: "OTHER2",
              lat: 37.408,
              gs: undefined,
            },
            { ...plane, hex: "c", alt_baro: "ground" },
          ],
        };
      };
    });
    await button.focus();
    await page.keyboard.press("Space");
    const status = page.locator(".home-flight-status");
    await expect(status).toContainText("1 in view");
    const dots = page.locator(".home-flight-trails circle");
    await expect(dots.first()).toBeVisible();
    // The camera pitch changes with zoom. The airframe should only rotate.
    async function checkAirframes() {
      const models = await page
        .locator(".home-aircraft svg > g")
        .evaluateAll((groups) =>
          groups.map((group) => {
            const { a, b, c, d } = group.transform.baseVal.getItem(0).matrix;
            return {
              scaleX: Math.hypot(a, b),
              scaleY: Math.hypot(c, d),
              determinant: a * d - b * c,
              heading: Math.atan2(b, a),
            };
          }),
        );
      expect(models.length).toBeGreaterThan(0);
      for (const model of models) {
        expect(model.scaleX).toBeCloseTo(1);
        expect(model.scaleY).toBeCloseTo(1);
        expect(model.determinant).toBeCloseTo(1);
        // The fixture flies southeast with the camera bearing set to -28°.
        expect(model.heading).toBeGreaterThan(Math.PI / 2);
        expect(model.heading).toBeLessThan(Math.PI);
      }
    }
    await checkAirframes();
    expect(await page.evaluate(() => window.routeQueries)).toEqual([]);
    const flight = page.getByRole("button", { name: /TEST101/ });
    const card = page.getByRole("dialog", { name: /Flight details/ });
    await flight.click();
    for (const detail of [
      "TEST101",
      "A320",
      "Example Airways",
      "LHR",
      "JFK",
      "London",
      "New York",
      "8,500 ft",
      "444 km/h",
    ])
      await expect(card).toContainText(detail);
    expect(await page.evaluate(() => window.routeQueries)).toEqual([
      { callsign: "TEST101" },
    ]);
    await page.keyboard.press("Escape");
    await expect(card).not.toBeVisible();
    await expect(flight).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(card).toContainText("Route unavailable");
    await card.getByRole("button", { name: "Retry" }).click();
    await expect(card).toContainText("Example Airways");
    await card.getByRole("button", { name: "Close flight details" }).click();
    await expect(card).not.toBeVisible();
    await expect(page.locator(".vox-hud-marker__label")).toBeHidden();
    await page.getByRole("button", { name: "Zoom out" }).click();
    await expect(status).toContainText("2 in view");
    await checkAirframes();
    await page.getByRole("button", { name: /OTHER2/ }).click();
    await expect(card).toContainText("No route listed");
    await expect(card).toContainText("—");
    await button.click();
    await expect(card).toHaveCount(0);
    await expect(status).toHaveCount(0);
    await expect(dots).toHaveCount(0);
    await expect(page.locator(".vox-hud-marker__label")).toBeVisible();
    await button.click();
    await expect(status).toContainText("1 in view");
    expect(await page.evaluate(() => window.flightQueries)).toEqual([
      { latCell: 150, lngCell: -488 },
    ]);
    await flight.click();
    await expect(card).toContainText("8,500 ft");
    const lookups = await page.evaluate(() => window.routeQueries.length);
    await page.clock.fastForward(31000);
    await expect(card).toContainText("9,200 ft");
    expect(await page.evaluate(() => window.routeQueries.length)).toBe(lookups);
    await page.keyboard.press("Escape");
    await page.clock.fastForward(31000);
    await expect(status).toContainText("unavailable");
    await expect(dots).toHaveCount(0);
    await expect(page.locator(".home-aircraft")).toHaveCount(0);
    await page.clock.fastForward(61000);
    await expect(status).toContainText("No flights in view");
    await page.clock.fastForward(31000);
    await expect(status).toContainText("limit reached");
    await page.clock.fastForward(90000);
    expect(await page.evaluate(() => window.flightQueries.length)).toBe(5);
    await button.click();
    await page.clock.fastForward(3700000);
    expect(await page.evaluate(() => window.flightQueries.length)).toBe(5);
    expect(errors).toEqual([]);
    console.log(
      "PASS Home greeting, flight layer, zoom, privacy, retry and rate limiting",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

const { chromium, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1330, height: 760 },
      colorScheme: "dark",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/src/screenshots/main.tsx*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        "installPlatform(mock)",
        "window.emitConnection = event => liveListeners.forEach(listener=>listener(event)); installPlatform(mock)",
      );
      await route.fulfill({ response, body });
    });
    await page.goto(url + "/screenshots.html?screen=setup");
    const button = (name) => page.getByRole("button", { name });
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    const copy = page.locator(".connection-stream-copy");
    await expect(page.locator(".connection-orbit")).toBeVisible();
    await expect(copy).toHaveText("Activity");
    const emit = (event) =>
      page.evaluate((event) => window.emitConnection(event), event);
    const write = {
      type: "canvas_activity",
      id: "saved",
      edge_id: "storage:demo-spotify:playback",
      instance_id: "demo-spotify",
      from: "spotify",
      to: "database",
      operation: "storage.write",
      count: 3,
    };
    await emit({ ...write, instance_id: "unknown", id: "ignored" });
    await expect(copy).toHaveText("Activity");
    await emit(write);
    await expect(copy).toHaveText("Spotify · 3 records saved");
    await emit({
      type: "connector_event",
      module: "spotify",
      capability: "emit_songs_played_event",
      listener: "timeline",
    });
    await expect(copy).toHaveText("Spotify · Delivered to Timeline");
    await button(/permissions view/).click();
    await expect(page.getByText("Connections by permission")).toBeVisible();
    await page.keyboard.press("Escape");
    await button(/Connection activity/).click();
    await button(/3 records saved/).click();
    await button("Close details").click();
    await button("Zoom in").click();
    const viewport = page.locator(".react-flow__viewport");
    const transform = () => viewport.evaluate((el) => el.style.transform);
    const before = await transform();
    await tab("List").click();
    await expect(page.locator(".connection-map")).toHaveAttribute("inert", "");
    const search = page.getByRole("searchbox", { name: "Search connections" });
    await page.keyboard.press("/");
    await expect(search).toBeFocused();
    await search.fill("nonexistent");
    await expect(page.getByText("No matching connections")).toBeVisible();
    await search.fill("spotify");
    const rows = page.locator(".connection-directory-row");
    await expect(rows).toHaveCount(1);
    await tab("Map").click();
    await expect.poll(transform).toBe(before);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await expect(page.locator(".connection-orbit")).toHaveCSS(
      "animation-name",
      "none",
    );
    await page.setViewportSize({ width: 760, height: 600 });
    await tab("List").click();
    await search.fill("spotify");
    await rows.click();
    await button("Close details").click();
    await button("Add node").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const marketplace = page.getByRole("searchbox", {
      name: "Search Marketplace",
    });
    await expect(marketplace).toBeFocused();
    await marketplace.fill("spotify");
    await button("Clear Marketplace search").click();
    await expect(marketplace).toHaveValue("");
    await expect(marketplace).toBeFocused();
    await marketplace.fill("vox");
    await marketplace.press("Escape");
    await expect(marketplace).toHaveValue("");
    await marketplace.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log(
      "PASS Connections activity, account filtering, view switching, reduced motion and compact controls",
    );
  } finally {
    await browser.close();
  }
})();

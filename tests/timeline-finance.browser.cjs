const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1300, height: 850 },
    });
    await page.route("**/src/screenshots/main.tsx*", async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      const fixture = `
        const request = mock.http.request;
        window.requests = [];
        mock.http.request = async req => {
          if (req.path.endsWith('/transaction')) {
            window.requests.push(req.path);
            const credit = req.path.endsWith('/credit/transaction');
            if (credit && window.requests.length === 2) throw Error("offline");
            return {direction: credit ? 'credit' : 'debit', amount_minor: '123456',
              currency: 'INR', merchant: credit ? '' : 'Sample Cafe', source: 'fold'};
          }
          const result = await request(req);
          if (req.path.endsWith('/timeline/events/query')) {
            result.events = result.events.slice(0,2).map((row,i) => ({
              event: {...row.event, id:i?'credit':'debit', title:i?'Money in':'Money out',
                content:{}, summary:null, event_type_id:'activity'},
              evidence:[{source_type:'finance'}]
            }));
          }
          return result;
        };
        installPlatform(mock);
      `;
      await route.fulfill({
        response,
        body: source.replace("installPlatform(mock)", fixture),
      });
    });
    await page.goto("http://127.0.0.1:1432/screenshots.html?screen=day");
    const panel = page.locator("#timeline-entry-panel");
    const row = (title) =>
      page.locator(".timeline-matrix-event").filter({ hasText: title }).first();
    await expect(
      row("Money out").locator(".lucide-banknote-arrow-up"),
    ).toBeVisible();
    expect(await page.evaluate(() => window.requests)).toEqual([]);
    await row("Money out").click();
    await expect(panel).toContainText("-₹1,234.56");
    await expect(panel).toContainText("ToSample Cafe");
    await expect(panel).toContainText("Fold");
    await expect(panel.locator("[data-page-header]")).toHaveCSS(
      "box-shadow",
      "none",
    );
    await expect(
      panel.getByRole("button", { name: /Edit|Delete/ }),
    ).toHaveCount(0);
    await panel.getByRole("button", { name: "Close details" }).click();
    await row("Money in").click();
    await panel.getByRole("button", { name: "Retry" }).click();
    await expect(panel).toContainText("+₹1,234.56");
    await expect(panel).toContainText("FromNot provided");
    await expect(panel.locator(".lucide-banknote-arrow-down")).toBeVisible();
    for (const width of [1300, 860]) {
      await page.setViewportSize({ width, height: 800 });
      for (const theme of ["light", "dark"]) {
        await page
          .locator("html")
          .evaluate((el, t) => (el.dataset.theme = t), theme);
        await expect(panel).toBeVisible();
        expect(
          await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
      }
    }
    console.log("PASS transaction inspector, direction, privacy, and retry");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

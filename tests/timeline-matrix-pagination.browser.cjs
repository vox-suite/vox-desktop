const {
  chromium,
  expect,
} = require("../../vox-web/node_modules/@playwright/test");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 850 },
    });
    await page.route("**/src/screenshots/main.tsx*", async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      assert(source.includes("installPlatform(mock)"));
      const fixture = `
        window.timelinePageRequests = [];
        const today = new Date();
        const displayDay = [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');
        const request = mock.http.request;
        mock.http.request = async (req) => {
          const body = req.body || {};
          const start = new Date(body.start_at);
          const day = [start.getFullYear(), String(start.getMonth()+1).padStart(2,'0'), String(start.getDate()).padStart(2,'0')].join('-');
          if (req.path.endsWith('/timeline/events/days')) {
            return { revision: 1, days: [{ day: displayDay, count: 48, rev: 'pagination', categories: [] }] };
          }
          if (req.path.endsWith('/timeline/events/query')) {
            if (day !== displayDay) return { events: [], next_cursor: null };
            window.timelinePageRequests.push(body.cursor || null);
            const example = entries(day)[0];
            const all = Array.from({length: 48}, (_, index) => ({
              ...example,
              event: { ...example.event, id: 'paged-'+index, title: 'Paged event '+index,
                group_id: groups[index%2].id, occurred_at: new Date(start.getTime() + index*60000).toISOString(),
                time_precision: 'minute', ended_at: null },
              evidence: [{ source_type: index % 2 ? 'github' : 'spotify' }]
            })).reverse();
            return body.cursor
              ? { events: all.slice(30), next_cursor: null }
              : { events: all.slice(0,30), next_cursor: 'second-page' };
          }
          return request(req);
        };
        installPlatform(mock);
      `;
      await route.fulfill({
        response,
        body: source.replace("installPlatform(mock)", fixture),
      });
    });
    await page.goto("http://127.0.0.1:1432/screenshots.html?screen=day");
    await expect(
      page.getByRole("tab", { name: "Week", exact: true }),
    ).toHaveAttribute("data-state", "active");
    const activity = page.getByRole("region", {
      name: "Timeline activity matrix",
    });
    await expect(
      activity.locator(".timeline-matrix-axis .timeline-matrix-tick"),
    ).toHaveCount(7);
    await page.getByRole("tab", { name: "Day", exact: true }).click();
    const list = page.getByRole("region", { name: "Timeline events" });
    const rows = list.locator(".timeline-matrix-event");
    await expect(
      activity.getByText("48 events", { exact: true }),
    ).toBeVisible();
    await expect(rows).toHaveCount(30);
    await expect(rows.first()).toContainText("Paged event 47");
    assert.deepEqual(await page.evaluate(() => window.timelinePageRequests), [
      null,
    ]);
    await list.locator(".timeline-matrix-events").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect(rows).toHaveCount(48);
    await expect(rows.last()).toContainText("Paged event 0");
    await expect(
      activity.getByText("48 events", { exact: true }),
    ).toBeVisible();
    assert.deepEqual(await page.evaluate(() => window.timelinePageRequests), [
      null,
      "second-page",
    ]);
    const matrix = page.getByRole("region", {
      name: "Timeline activity matrix",
    });
    await expect(
      matrix.locator(".timeline-matrix-axis .timeline-matrix-tick").first(),
    ).toHaveText("00:00");
    await expect(matrix.locator(".timeline-matrix-lane")).toHaveCount(0);
    await list.getByRole("button", { name: "GitHub", exact: true }).click();
    await expect(rows).toHaveCount(24);
    await list.getByRole("button", { name: "All activity" }).click();
    await expect(rows).toHaveCount(48);
    await activity.locator(".timeline-matrix-tick").first().click();
    await expect(list.getByText("00:00–01:00")).toBeVisible();
    await list.getByRole("button", { name: "All events" }).click();
    const cell = matrix.getByRole("button", {
      name: /GitHub ×24.*Spotify ×24|Spotify ×24.*GitHub ×24/,
    });
    await expect(matrix.locator(".timeline-matrix-row")).toHaveCount(1);
    await cell.click();
    await expect(rows).toHaveCount(48);
    await list.getByRole("button", { name: "All events" }).click();
    const gitHubMark = cell.locator("img").nth(1);
    await expect(gitHubMark).toBeVisible();
    const reference = await page.request.get(
      "http://127.0.0.1:1432/src/assets/brands/github.svg",
    );
    const source = await gitHubMark.getAttribute("src");
    const rendered = source.startsWith("data:")
      ? decodeURIComponent(source.slice(source.indexOf(",") + 1))
      : await (await page.request.get(new URL(source, page.url()).href)).text();
    const pathData = (await reference.text()).match(/d="([^"]+)"/)[1];
    assert(rendered.includes(pathData), "the mark uses GitHub's official path");
    const positions = await cell
      .locator(".timeline-matrix-count")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().top),
      );
    assert.equal(positions.length, 2);
    assert.equal(positions[0], positions[1]);
    await page.getByRole("tab", { name: "Month", exact: true }).click();
    const monthLength = await page.evaluate(() => {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    });
    await expect(
      activity.locator(".timeline-matrix-axis .timeline-matrix-tick"),
    ).toHaveCount(monthLength);
    await expect(
      page.getByRole("region", { name: "Timeline events" }),
    ).toBeVisible();
    console.log(
      "PASS infinite scrolling, exact total, matrix alignment, and GitHub branding",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

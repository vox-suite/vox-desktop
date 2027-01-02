const { chromium, webkit, expect } = require("@playwright/test");
const url = process.env.VOX_LAYOUT_TEST_URL || "http://127.0.0.1:1432";
(async () => {
  const browser = await (
    process.env.BLUEPRINT_WEBKIT ? webkit : chromium
  ).launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 680 },
    });
    page.setDefaultTimeout(5000);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const snap = async (name) => {
      if (process.env.BLUEPRINT_SCREENSHOTS)
        await page.screenshot({
          path: process.env.BLUEPRINT_SCREENSHOTS + "/" + name + ".png",
        });
    };
    const row = {
      id: "64420b35-9e58-4bbd-a562-2cf946813ccb",
      updated: new Date().toISOString(),
      revision: 1,
      document: {
        drawing: {
          title: "Thermodynamics",
          links: [],
          steps: [
            {
              id: "one",
              label: "Heat exchange",
              x: 0,
              y: 0,
              scene: [["circle", 180, 90, 50]],
              marks: [
                {
                  part: "ink",
                  shape: [
                    "stroke",
                    [
                      [120, 95],
                      [190, 115],
                    ],
                  ],
                },
              ],
            },
          ],
        },
        answers: [],
        messages: Array.from({ length: 102 }, (_, i) => ({
          from: i % 2 ? "vox" : "user",
          text: "Step " + i,
        })),
      },
    };
    const remote = () =>
      page.evaluate(
        (r) =>
          sessionStorage.setItem("fixture.blueprints", JSON.stringify([r])),
        row,
      );
    await page.goto(url + "/screenshots.html?screen=blueprint");
    await remote();
    await page.reload();
    await page.locator(".bp-library-row").click();
    await expect(page.locator("[data-author=user]").first()).toBeVisible();
    await expect(page.locator(".bp-vector circle").first()).toBeVisible();
    await button("Chat").click();
    await expect(page.locator(".bp-message")).toHaveCount(102);
    await button("Close chat").click();
    row.revision++;
    row.document.messages.push({
      from: "user",
      text: "Continue from my phone",
    });
    await remote();
    await button("All blueprints").click();
    await page.locator(".bp-library-row").click();
    await button("Chat").click();
    await expect(page.locator(".bp-message")).toHaveCount(103);
    await expect(page.locator(".bp-message").last()).toContainText(
      "Continue from my phone",
    );
    await button("Close chat").click();
    await button("All blueprints").click();
    await button("Delete Thermodynamics").click();
    await page.waitForTimeout(180);
    await snap("delete");
    await button("Cancel").click();
    await expect(page.locator(".bp-library-row")).toHaveCount(1);
    await button("Delete Thermodynamics").click();
    await button("Delete").click();
    await expect(page.locator(".bp-library-row")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("Your first blueprint")).toBeVisible();
    expect(
      await page.evaluate(() => sessionStorage.getItem("fixture.blueprints")),
    ).toBe("[]");
    console.log(
      "PASS ink, 102 messages, newer remote revision, cancel and delete",
    );
  } finally {
    await browser.close();
  }
})();

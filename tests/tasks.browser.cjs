const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1120, height: 640 },
      locale: "en-US",
    });
    const url =
      (process.env.VOX_MEETINGS_TEST_URL || "http://127.0.0.1:1432") +
      "/tests/meetings-preview.html?tasks";
    await page.clock.setFixedTime(new Date("2029-01-12T12:00:00"));
    await page.goto(url);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
    const details = page.locator("#task-details");
    const create = page.getByRole("button", { name: "New task" });
    await expect(create).toHaveCSS("background-image", /gradient/);
    await expect(create.locator("svg")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Refresh tasks" }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^To do/ })).toBeVisible();
    await expect(page.locator(".task-entry time")).toHaveAttribute(
      "datetime",
      "2029-01-11T11:00:00Z",
    );
    await expect(page.locator(".task-entry time")).toContainText("Created");
    const row = page.locator(".task-entry").first();
    await row.hover();
    await expect(row).toHaveCSS("border-radius", "0px");
    await click("Send the launch proposal");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".task-open")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const handle = page.getByLabel("Resize task details");
    await expect(handle).toBeVisible();
    const before = await details.boundingBox();
    await handle.press("ArrowLeft");
    await expect
      .poll(async () => (await details.boundingBox()).width)
      .toBeGreaterThan(before.width);
    await expect(details).toContainText("Estimated deadline");
    await expect(details).toContainText("Include milestones");
    await details.getByLabel("Estimate costs").check();
    await expect(details).toContainText("1 of 1 done");
    await details.getByLabel("New subtask").fill("Share draft");
    await click("Add subtask");
    await expect(details).toContainText("1 of 2 done");
    const meter = details.locator(".task-step-meter");
    await expect(meter.locator("i")).toHaveCount(2);
    await expect(meter.locator('[data-done="true"]')).toHaveCount(1);
    await expect(details.getByLabel("Share draft")).not.toBeChecked();
    await click("Edit");
    await details
      .getByLabel("Description")
      .fill("Send to Priya before review.");
    await click("Save description");
    await expect(details).toContainText("Send to Priya");
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(page.getByText("Review ownership")).toBeVisible();
    const reads = await page.evaluate(() => {
      let count = 0;
      const record = () => count++;
      window.addEventListener("task-read", record);
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.removeEventListener("task-read", record);
      return count;
    });
    expect(reads).toBe(1);
    const liveReads = await page.evaluate(async () => {
      let count = 0;
      const record = () => count++;
      window.addEventListener("task-read", record);
      const emit = (detail) =>
        window.dispatchEvent(
          new CustomEvent("meeting-fixture-live", { detail }),
        );
      const change = {
        type: "canvas_activity",
        from: "tasks",
        to: "database",
        operation: "storage.write",
      };
      emit({ ...change, from: "spotify" });
      emit({ type: "canvas_stream", connected: false });
      const unrelated = count;
      emit(change);
      emit({ ...change, operation: "storage.delete" });
      emit(change);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const burst = count;
      emit({ type: "canvas_stream", connected: true });
      window.removeEventListener("task-read", record);
      return { unrelated, burst, reconnected: count };
    });
    expect(liveReads).toEqual({ unrelated: 0, burst: 2, reconnected: 3 });
    const search = page.getByRole("searchbox");
    await page.keyboard.press("/");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await search.fill("priya");
    await expect(page.locator(".task-entry")).toHaveCount(1);
    await click("Clear search");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await search.fill("nothing");
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await click("Clear filters");
    await expect(search).toHaveValue("");
    await click("Open meeting");
    await expect(page).toHaveURL(/#meeting$/);
    await page.getByTitle("Select date range").click();
    await click("Today");
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await page.getByTitle("Select date range").click();
    await expect(page.getByRole("tab")).toHaveCount(4);
    await page.getByRole("tab", { name: "All" }).click();
    await expect(page.getByTitle("Select date range")).toContainText(
      "All dates",
    );
    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(
      page.locator("[data-page-header] input[type=search]"),
    ).toBeVisible();
    const dragTo = (state) =>
      page
        .locator(".task-open")
        .dragTo(page.locator(`.task-group[data-state="${state}"]`), {
          targetPosition: { x: 30, y: 16 },
          timeout: 4500,
        });
    await dragTo("done");
    await expect(
      page.locator('.task-entry[data-state="suggested"]'),
    ).toHaveCount(1);
    await expect(page.locator("[data-drop]")).toHaveCount(0);
    await page.evaluate(() => sessionStorage.setItem("holdMove", "yes"));
    await dragTo("confirmed");
    await expect(details).toHaveCount(0);
    await expect(page.locator(".task-open")).toHaveAttribute(
      "draggable",
      "false",
    );
    await expect(
      page.locator('.task-entry[data-state="confirmed"][aria-busy="true"]'),
    ).toHaveCount(1);
    await page.evaluate(() => {
      sessionStorage.removeItem("holdMove");
      window.dispatchEvent(new Event("release-move"));
    });
    await expect(page.getByRole("alert")).toContainText("undone");
    await expect(
      page.locator('.task-entry[data-state="suggested"]'),
    ).toHaveCount(1);
    await click("Confirm");
    await expect(page.getByText(/0 of 1 done/)).toBeVisible();
    await expect(page.locator(".task-entry time")).toHaveAttribute(
      "datetime",
      "2030-02-01T09:00:00Z",
    );
    await expect(page.locator(".task-entry time")).toContainText("Due");
    await dragTo("done");
    await expect(page.getByText(/1 of 1 done/)).toBeVisible();
    await dragTo("confirmed");
    await expect(page.getByText(/0 of 1 done/)).toBeVisible();
    await click("Mark done");
    await click("Reopen");
    await click("New task");
    const newTitle = page.getByPlaceholder("Send the project proposal");
    await newTitle.press("/");
    await expect(newTitle).toHaveValue("/");
    await page
      .getByPlaceholder("Send the project proposal")
      .fill("Review budget");
    await page
      .getByPlaceholder("Add context or next steps")
      .fill("Compare January invoices");
    await page.getByLabel("Deadline").fill("2029-01-12T09:30");
    await click("Add task");
    await expect(page.locator(".task-entry .task-open")).toHaveText([
      "Review budget",
      "Send the launch proposal",
    ]);
    await page.getByTitle("Select date range").click();
    await page.getByRole("button", { name: /January 11.*2029/ }).click();
    await page.getByRole("button", { name: /January 13.*2029/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTitle("Select date range")).toContainText(
      "Jan 11 – Jan 13",
    );
    await expect(page.locator(".task-open")).toHaveText(["Review budget"]);
    await page.getByTitle("Next", { exact: true }).click();
    await expect(page.getByTitle("Select date range")).toContainText(
      "Jan 14 – Jan 16",
    );
    await expect(page.locator(".task-open")).toHaveCount(0);
    await page.getByTitle("Previous", { exact: true }).click();
    await click("Review budget");
    await expect(details).toContainText("Compare January invoices");
    await click("Edit");
    await details.getByLabel("Description").fill("");
    await click("Save description");
    await expect(details).toContainText("No description yet.");
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await page.getByTitle("Select date range").click();
    await click("Today");
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await expect(page.getByText("Review budget")).toBeVisible();
    await page.getByRole("button", { name: /^To do/ }).click();
    await click("Mark done");
    await expect(page.getByText("Review budget")).toHaveCount(0);
    await page.getByRole("button", { name: /^Done/ }).click();
    await expect(page.getByText("Review budget")).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 760 });
    await expect(page.locator(".task-entry").first()).toHaveCSS(
      "animation-name",
      "none",
    );
    await expect(page.getByRole("button", { name: /^Done/ })).toBeVisible();
    expect(
      await page
        .locator(".tasks-page [data-page-body]")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await click("Review budget");
    await expect(details.getByLabel("Close details")).toBeFocused();
    await expect(handle).toBeHidden();
    await expect(
      details.getByText("Created", { exact: true }),
    ).toBeInViewport();
    await click("Close details");
    await expect(page.locator(".task-open")).toBeFocused();
    await page.reload();
    await click("Dismiss");
    await expect(page.getByText("Send the launch proposal")).toHaveCount(0);
    await page.setViewportSize({ width: 1160, height: 800 });
    await page.goto(url + "#workload");
    await page.reload();
    const today = page
      .locator(".task-period")
      .filter({ hasText: "Confirm the rollout plan" });
    await expect(page.locator(".task-summary")).toContainText("1 of 8 done");
    await expect(
      page.locator(".task-step-meter").first().locator("i"),
    ).toHaveCount(5);
    await expect(today.locator("summary")).toContainText("1h 15m estimated");
    await today.locator("summary").click();
    await expect(today.locator("ul")).toBeHidden();
    await today.locator("summary").click();
    const estimate = page.getByRole("combobox", {
      name: /Time left for ISS-403949/,
    });
    await expect(estimate).toHaveText("1h 30m");
    await expect(estimate).toHaveAttribute("title", /Vox estimate/);
    const issue = page.locator(".task-entry").filter({ hasText: "ISS-403949" });
    await expect(issue.locator(".task-open")).toHaveText(
      "Fix Customer Portal Playwright failures",
    );
    await expect(issue.locator(".task-metadata")).toContainText("ISS-403949");
    await issue.locator(".task-open").click();
    await expect(details.locator("h2")).toHaveText(
      "Fix Customer Portal Playwright failures",
    );
    await expect(details.locator("header")).toContainText("DevRev · ISS-403949");
    await expect(details.locator(".task-schedule")).toContainText("Vox estimate");
    await expect(details.locator(".task-step-meter i")).toHaveCount(5);
    await click("Close details");
    await estimate.click();
    await page.getByRole("option", { name: "1h 30m", exact: true }).click();
    await expect(estimate).toHaveAttribute("title", "Your estimate");
    await estimate.click();
    await page
      .getByRole("option", { name: "Let Vox estimate", exact: true })
      .click();
    await expect(estimate).toContainText("Auto");
    await expect(issue.locator("time")).toHaveAttribute(
      "aria-label",
      /^Overdue/,
    );
    await click("Effort");
    await expect(issue.locator("time")).toHaveClass(/text-destructive/);
    await expect(
      page.getByText("Up to 30 min", { exact: false }).first(),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: /Time left for Review the new composer/ })
      .click();
    await page.getByRole("option", { name: "45m", exact: true }).click();
    await expect(
      page.getByRole("combobox", {
        name: /Time left for Review the new composer/,
      }),
    ).toContainText("45m");
    await click("Deadline");
    await expect(
      page
        .locator(".task-period")
        .filter({ hasText: "Review the new composer" })
        .locator("summary"),
    ).toContainText("45m estimated");
    await search.fill("Step 5");
    await expect(page.locator(".task-entry")).toHaveCount(1);
    await search.press("Escape");
    await expect(search).toHaveValue("");
    for (const mode of ["light", "dark"]) {
      for (const accent of ["blue", "red", "orange"]) {
        await page.evaluate(
          ([mode, accent]) => {
            document.documentElement.dataset.theme = mode;
            document.documentElement.dataset.accent = accent;
          },
          [mode, accent],
        );
        for (const width of [1160, 820, 680, 390, 320]) {
          await page.setViewportSize({ width, height: 760 });
          for (const selector of [
            "[data-workspace-dates]",
            "[data-page-header]",
          ]) {
            const toolbar = page.locator(".tasks-page > " + selector);
            expect(
              await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth),
            ).toBe(true);
          }
          expect(
            await page
              .locator(".tasks-page [data-page-body]")
              .evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true);
        }
      }
    }
    console.log("Task flows passed");
  } finally {
    await browser.close();
  }
})();

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DesktopControlStore,
  desktopStore,
} from "../src/features/desktop-control/store.ts";
import { applyAppCommand } from "../src/features/desktop-control/commands.ts";
import { executeDesktopCommand } from "../src/features/desktop-control/execute.ts";
test("changed page rejects stale command without executing", async () => {
  const store = new DesktopControlStore();
  const revision = store.snapshot().revision;
  store.navigate("timeline");
  let executed = false;
  const result = await applyAppCommand(
    {
      commandId: "a",
      expiresAt: "2099-01-01T00:00:00Z",
      expectedRevision: revision,
      action: "timeline_filter",
      arguments: {},
    },
    store,
    async () => {
      executed = true;
      return {};
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.error, "stale_context");
  assert.equal(executed, false);
});
test("duplicate command returns original result without repeating mutation", async () => {
  const store = new DesktopControlStore();
  let calls = 0;
  const command = {
    commandId: "b",
    expiresAt: "2099-01-01T00:00:00Z",
    expectedRevision: null,
    action: "timeline_filter",
    arguments: { scope: "day" },
  };
  const execute = async () => {
    calls++;
    return { timelineFilter: true };
  };
  const [a, b] = await Promise.all([
    applyAppCommand(command, store, execute),
    applyAppCommand(command, store, execute),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(calls, 1);
});
test("expired or unknown commands never execute", async () => {
  const store = new DesktopControlStore();
  let calls = 0;
  const execute = async () => {
    calls++;
    return {};
  };
  assert.equal(
    (
      await applyAppCommand(
        {
          commandId: "c",
          expiresAt: "2000-01-01",
          expectedRevision: null,
          action: "navigate",
          arguments: {},
        },
        store,
        execute,
      )
    ).error,
    "expired",
  );
  assert.equal(
    (
      await applyAppCommand(
        {
          commandId: "d",
          expiresAt: "2099-01-01",
          expectedRevision: null,
          action: "run_command",
          arguments: {},
        },
        store,
        execute,
      )
    ).error,
    "unsupported",
  );
  assert.equal(calls, 0);
});
test("sign-out clears the previous account's Timeline context", () => {
  const store = new DesktopControlStore();
  store.patch({
    page: "timeline",
    timeline: {
      startAt: "2026-10-01",
      endAt: "2026-10-02",
      timezone: "UTC",
      spendingOnly: true,
      merchant: "Private merchant",
      category: null,
    },
  });
  store.reset();
  assert.equal(store.snapshot().page, "agent");
  assert.equal(store.snapshot().timeline, null);
});

test("retired feature commands cannot invoke Desktop handlers", async () => {
  const store = new DesktopControlStore();
  const retired = [
    "draw_diagram",
    "create_space",
    "list_pulse_measurements",
    "terminal_panel",
  ];
  for (const action of retired) {
    const result = await applyAppCommand(
      {
        commandId: action,
        expiresAt: "2099-01-01T00:00:00Z",
        expectedRevision: null,
        action,
        arguments: {},
      },
      store,
      async () => {
        assert.fail(`Retired action ${action} reached a handler`);
      },
    );
    assert.equal(result.error, "unsupported");
  }
});

test("remote Timeline filtering acknowledges the view change without event records", async () => {
  try {
    const result = await applyAppCommand(
      {
        commandId: "display-timeline",
        expiresAt: "2099-01-01T00:00:00Z",
        expectedRevision: null,
        action: "timeline_filter",
        arguments: { range: "today", timezone: "Asia/Kolkata" },
      },
      desktopStore,
      executeDesktopCommand,
    );
    assert.equal(result.ok, true);
    assert.deepEqual(result.output, { page: "timeline", filterApplied: true });
    assert.equal(result.context.timeline?.timezone, "Asia/Kolkata");
  } finally {
    desktopStore.reset();
  }
});

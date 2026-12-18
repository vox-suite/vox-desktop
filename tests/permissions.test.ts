import assert from "node:assert/strict";
import { test } from "node:test";
import {
  permissionStep,
  observePermissions,
  requestPermission,
  type Snapshot,
  type Kind,
  type PermissionPort,
} from "../src/platform/permissions.ts";

const pending: Snapshot = {
  microphone: "pending",
  notifications: "pending",
  location: "pending",
  slack: "scoped",
};

test("only undecided native prompts are offered, denial recovers via Settings", () => {
  for (const kind of ["microphone", "notifications", "location"] as const) {
    assert.equal(permissionStep(kind, pending).request, true);
    for (const state of [
      "allowed",
      "restricted",
      "denied",
      "quiet",
      "unknown",
    ] as const) {
      assert.equal(
        permissionStep(kind, { ...pending, [kind]: state }).request,
        false,
      );
    }
    assert.equal(permissionStep(kind).label, "Status unknown");
  }
});

test("audio-only and target-specific Slack access cannot be inferred", () => {
  assert.equal(permissionStep("audio", pending).state, "manual");
  assert.equal(permissionStep("audio", pending).request, false);
  assert.match(permissionStep("slack", pending).label, /manually/);
  assert.equal(permissionStep("slack", pending).request, false);
  assert.equal(
    permissionStep("slack", { ...pending, slack: "allowed" }).label,
    "Allowed",
  );
});

test("refresh is passive, ignores stale responses and recovers after failure", async () => {
  const values: (Snapshot | null)[] = [];
  const first = Promise.withResolvers<Snapshot>();
  let status = () => first.promise;
  let actions = 0;
  const observer = observePermissions(
    {
      status: () => status(),
      action: async () => {
        actions++;
      },
    },
    (value) => values.push(value),
  );
  const old = observer.refresh();
  status = async () => {
    throw Error("unavailable");
  };
  await observer.refresh();
  status = async () => ({ ...pending, microphone: "allowed" });
  await observer.refresh();
  first.resolve(pending);
  await old;
  const last = observer.refresh();
  observer.dispose();
  await last;
  assert.deepEqual(values, [null, { ...pending, microphone: "allowed" }]);
  assert.equal(actions, 0);
});

test("notification failure offers recovery without opening Settings automatically", async () => {
  const calls: unknown[] = [];
  const messages: string[] = [];
  const port: PermissionPort = {
    status: async () => pending,
    action: async (...args) => {
      calls.push(args);
      throw Error("dispatch failed");
    },
  };
  requestPermission(
    port,
    "notifications",
    (message) => messages.push(message),
    () => assert.fail(),
  );
  await Promise.resolve();
  assert.deepEqual(calls, [["notifications", true]]);
  assert.match(messages[0], /System Settings → Notifications/);
});

test("refresh does not extend timeout and a late native result is ignored", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const result = Promise.withResolvers<void>();
  const port: PermissionPort = {
    status: async () => pending,
    action: () => result.promise,
  };
  const messages: string[] = [];
  requestPermission(
    port,
    "notifications",
    (message) => messages.push(message),
    () => assert.fail(),
  );
  t.mock.timers.tick(59000);
  await observePermissions(port, () => {}).refresh();
  assert.deepEqual(messages, []);
  t.mock.timers.tick(1000);
  assert.match(messages[0], /stopped waiting/);
  result.resolve();
  await Promise.resolve();
  assert.equal(messages.length, 1);
});

test("stopping the watch suppresses late failures and leaves other actions available", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const result = Promise.withResolvers<void>();
  const calls: Kind[] = [];
  const port: PermissionPort = {
    status: async () => pending,
    action: async (kind) => {
      calls.push(kind);
      if (kind === "notifications") return result.promise;
    },
  };
  const stop = requestPermission(
    port,
    "notifications",
    () => assert.fail(),
    () => assert.fail(),
  );
  stop();
  result.reject(Error("late failure"));
  let completed = false;
  const finish = requestPermission(
    port,
    "location",
    () => assert.fail(),
    () => {
      completed = true;
    },
  );
  await Promise.resolve();
  finish();
  t.mock.timers.tick(61000);
  assert.equal(completed, true);
  assert.deepEqual(calls, ["notifications", "location"]);
});

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { HttpRequest } from "../src/platform/ports.ts";

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith("@/")) return next(specifier, context);
    const path =
      specifier === "@/platform" ? "platform/index" : specifier.slice(2);
    return next(new URL(`../src/${path}.ts`, import.meta.url).href, context);
  },
});
const { installPlatform } = await import("../src/platform/index.ts");
const { timelineDays } = await import("../src/features/timeline/day-store.ts");
const { cancelPersist } = await import("../src/features/persist.ts");
hook.deregister();

test("revoking a module link drops cached Timeline entries and rejects an old response", async () => {
  const day = "2026-12-07";
  const projected = {
    event: { id: "projected", title: "Synthetic Strava walk" },
  };
  let detached = false;
  let finishOldRequest!: (value: unknown) => void;
  let started!: () => void;
  const secondPage = new Promise<void>((resolve) => {
    started = resolve;
  });
  const oldResponse = new Promise((resolve) => {
    finishOldRequest = resolve;
  });
  installPlatform({
    http: {
      async request<T>({ path, body }: HttpRequest): Promise<T> {
        if (path.endsWith("/days")) {
          return {
            days: detached ? [] : [{ day, count: 1, rev: "1", categories: [] }],
          } as T;
        }
        if ((body as { cursor?: string }).cursor) {
          started();
          return (await oldResponse) as T;
        }
        return { events: [projected], next_cursor: "older" } as T;
      },
    },
    live: { subscribe: () => () => {} },
  });

  try {
    const request = timelineDays.loadRange("", [day]);
    await secondPage;
    assert.equal(timelineDays.entry("", day).items.length, 1);

    detached = true;
    timelineDays.invalidate({ dropCachedData: true });
    assert.deepEqual(timelineDays.entry("", day).items, []);
    assert.equal(timelineDays.count("", day), undefined);

    finishOldRequest({ events: [projected], next_cursor: null });
    await request;
    assert.deepEqual(timelineDays.entry("", day).items, []);
    await timelineDays.loadRange("", [day]);
    assert.deepEqual(timelineDays.entry("", day).items, []);
  } finally {
    timelineDays.reset();
    cancelPersist();
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { MeetingLibrary } from "../src/features/meetings/controller.ts";
import type { Meeting, MeetingsPort } from "../src/features/meetings/types.ts";
const meeting = (id: string, revision = 0, notes = ""): Meeting => ({
  id,
  title: id,
  state: "transcript_ready",
  revision,
  notes,
  analysis: null,
  action_reviews: [],
  created_ms: 1,
  updated_ms: 1,
  mic_frames: 0,
  system_frames: 0,
  audio_available: false,
  audio_cleanup_pending: false,
  cross_source_alignment_verified: false,
  tracks: [],
});
const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
function port(overrides: Partial<MeetingsPort> = {}): MeetingsPort {
  return {
    list: async () => [],
    get: async (id) => meeting(id),
    exportText: async () => false,
    ...overrides,
  };
}
test("late meeting fetch cannot replace the current selection", async () => {
  const a = deferred<Meeting>();
  const lib = new MeetingLibrary(
    port({ get: async (id) => (id === "a" ? a.promise : meeting("b")) }),
  );
  const pending = lib.select("a");
  await lib.select("b");
  a.resolve(meeting("a"));
  await pending;
  assert.equal(lib.snapshot().detail?.id, "b");
});
test("closing an account prevents late data from being displayed", async () => {
  const a = deferred<Meeting>();
  const lib = new MeetingLibrary(port({ get: () => a.promise }));
  const pending = lib.select("a");
  lib.close();
  a.resolve(meeting("a", 0, "private"));
  await pending;
  assert.equal(lib.snapshot().detail, null);
  assert.equal(lib.snapshot().selectedId, null);
});
test("pagination appends unique items and stops on a short page", async () => {
  let calls = 0;
  const lib = new MeetingLibrary(
    port({
      list: async () => {
        calls++;
        return calls === 1
          ? Array.from({ length: 20 }, (_, i) => ({
              ...meeting(String(i)),
              has_transcript: false,
            }))
          : [
              { ...meeting("19"), has_transcript: false },
              { ...meeting("20"), has_transcript: false },
            ];
      },
    }),
  );
  await lib.load();
  await lib.loadMore();
  assert.equal(lib.snapshot().items.length, 21);
  assert.equal(lib.snapshot().hasMore, false);
});

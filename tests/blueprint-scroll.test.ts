import { test } from "node:test";
import assert from "node:assert/strict";
import { arrange, locate } from "../src/features/blueprint/scroll.ts";

test("Vox budgets scroll distance per step, including extended captions", () => {
  const row = { label: "Drive", id: "a", x: 0, y: 0, note: "Piston" };
  const parts = arrange([
    { ...row, ms: 1600 },
    { ...row, id: "b", ms: 4800, text_ms: 6400 },
  ]);
  assert.equal(parts[0].motion, 200);
  assert.equal(parts[1].motion, 600);
  assert.equal(parts[1].end, 1000);
  assert.deepEqual(
    [1000, 201, 200, 199, 0].map((offset) => locate(parts, offset)),
    [1, 1, 1, 0, 0],
  );
});

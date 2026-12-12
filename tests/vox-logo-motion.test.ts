import assert from "node:assert/strict";
import { test } from "node:test";
import { MODE_FRAMES, resolvePreset } from "thinking-orbs";
import {
  blendOrbWeights,
  orbWeights,
  shapeVoxRibbon,
  VOX_RIBBON_PERIOD,
} from "../src/components/vox-logo-motion.ts";

const size = 64;
const { mode, opts } = resolvePreset("composing", size);
const frame = (time: number) => MODE_FRAMES[mode](size, time, opts).dots;

test("the idle orb keeps the original ribbon and each morph preserves its particles", () => {
  const original = frame(3.1);
  const idle = frame(3.1);
  shapeVoxRibbon(idle, size, 3.1, orbWeights("idle"));
  assert.deepEqual(idle, original);

  for (const state of ["connecting", "error"] as const) {
    const points = frame(3.1);
    const before = points.map((dot) => ({
      dot,
      x: dot.x,
      y: dot.y,
      r: dot.r,
      white: dot.white,
      a: dot.a,
    }));
    shapeVoxRibbon(points, size, 3.1, orbWeights(state));
    const identities = new Set(points);
    assert.equal(points.length, before.length);
    assert(
      before.some(({ dot, x, y }) => Math.hypot(dot.x - x, dot.y - y) > 1),
    );
    for (const { dot, r, white, a } of before) {
      assert(identities.has(dot));
      assert.equal(dot.r, r);
      assert.equal(dot.white, white);
      assert.equal(dot.a, a);
    }
  }
});

test("the original ribbon and each deformation return to the same point at the loop seam", () => {
  const time = 3.27;
  for (const state of ["idle", "connecting", "active", "error"] as const) {
    const first = frame(time);
    const next = frame(time + VOX_RIBBON_PERIOD);
    shapeVoxRibbon(first, size, time, orbWeights(state));
    shapeVoxRibbon(next, size, time + VOX_RIBBON_PERIOD, orbWeights(state));
    assert.equal(first.length, next.length);
    for (const [index, dot] of first.entries()) {
      assert(Math.abs(dot.x - next[index].x) < 1e-8);
      assert(Math.abs(dot.y - next[index].y) < 1e-8);
      assert(Math.abs(dot.z - next[index].z) < 1e-8);
    }
  }
});

test("changing state during a morph starts from the current mix", () => {
  const current = blendOrbWeights(
    orbWeights("idle"),
    orbWeights("connecting"),
    0.41,
  );
  const target = orbWeights("error");
  assert.deepEqual(blendOrbWeights(current, target, 0), current);
  assert.deepEqual(blendOrbWeights(current, target, 1), target);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOrbTransparency } from "../src/components/vox-logo-motion.ts";

test("the matte clears the dark backdrop and leaves full highlights opaque", () => {
  const pixels = Uint8ClampedArray.of(2, 2, 10, 255, 135, 220, 255, 255);
  applyOrbTransparency(pixels);

  assert.equal(pixels[3], 0);
  assert.deepEqual([...pixels.subarray(4)], [135, 220, 255, 255]);
});

test("the blue halo retains its hue as it fades into partial transparency", () => {
  const halo = Uint8ClampedArray.of(12, 24, 60, 255);
  applyOrbTransparency(halo);

  assert.deepEqual([...halo], [51, 102, 255, 52]);
});

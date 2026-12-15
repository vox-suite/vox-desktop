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

test("warm accents preserve the halo opacity and white reflections", () => {
  const original = Uint8ClampedArray.of(12, 24, 60, 255, 255, 255, 255, 255);
  const red = original.slice();
  const orange = original.slice();
  applyOrbTransparency(red, "red");
  applyOrbTransparency(orange, "orange");
  for (const pixels of [red, orange]) {
    assert.equal(pixels[3], 52);
    assert.equal(pixels[0], 255);
    assert.deepEqual([...pixels.slice(4)], [255, 255, 255, 255]);
  }
  assert.ok(orange[1] > red[1]);
});

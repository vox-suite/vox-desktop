export type VoxOrbVisualState = "idle" | "connecting" | "active" | "error";

export function applyOrbTransparency(data: Uint8ClampedArray) {
  for (let offset = 0; offset < data.length; offset += 4) {
    const brightest = Math.max(
      data[offset],
      data[offset + 1],
      data[offset + 2],
    );
    // Treat the original light as premultiplied over black. This keeps the
    // halo luminous on dark surfaces and avoids a dark fringe on light ones.
    const alpha = Math.max(0, (brightest - 10) / 245);
    if (alpha > 0) {
      const lift = 255 / brightest;
      data[offset] *= lift;
      data[offset + 1] *= lift;
      data[offset + 2] *= lift;
    }
    data[offset + 3] = 255 * alpha;
  }
}

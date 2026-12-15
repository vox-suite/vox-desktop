import type { Accent } from "../lib/theme";

export type VoxOrbVisualState = "idle" | "connecting" | "active" | "error";

export function applyOrbTransparency(
  data: Uint8ClampedArray,
  accent: Accent = "blue",
) {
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
      // Map the blue highlights and cyan streaks into the warm palette
      // during the existing matte pass. White reflections stay white.
      const r = data[offset] * lift;
      const g = data[offset + 1] * lift;
      const b = data[offset + 2] * lift;
      if (accent === "blue") {
        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
      } else {
        data[offset] = Math.max(b, r);
        data[offset + 1] =
          accent === "red" ? 0.6 * r + 0.4 * g : 0.55 * g + 0.45 * b;
        data[offset + 2] =
          accent === "red" ? 0.78 * r + 0.22 * g : Math.min(r, g);
      }
    }
    data[offset + 3] = 255 * alpha;
  }
}

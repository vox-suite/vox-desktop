import type { Dot } from "thinking-orbs";

export type VoxOrbVisualState = "idle" | "connecting" | "active" | "error";

export type VoxOrbWeights = Record<VoxOrbVisualState, number>;

const states: VoxOrbVisualState[] = ["idle", "connecting", "active", "error"];
const cycle = Math.PI * 2;

// The original ribbon oscillates at 1.7 and 1.1 radians per engine second.
export const VOX_RIBBON_PERIOD = cycle * 10;

export function orbWeights(state: VoxOrbVisualState): VoxOrbWeights {
  return Object.fromEntries(
    states.map((item) => [item, Number(item === state)]),
  ) as VoxOrbWeights;
}

export function blendOrbWeights(
  from: VoxOrbWeights,
  to: VoxOrbWeights,
  progress: number,
): VoxOrbWeights {
  const p = Math.max(0, Math.min(1, progress));
  // A quintic easing starts and ends without a velocity or acceleration jump.
  const amount = p * p * p * (p * (p * 6 - 15) + 10);
  return Object.fromEntries(
    states.map((state) => [
      state,
      from[state] + (to[state] - from[state]) * amount,
    ]),
  ) as VoxOrbWeights;
}

/** Bend the original ribbon's points in place, so every column keeps its dots. */
export function shapeVoxRibbon(
  dots: Dot[],
  size: number,
  time: number,
  { connecting, active, error }: VoxOrbWeights,
) {
  if (connecting + active + error === 0) return;
  const phase = (time / VOX_RIBBON_PERIOD) * cycle;
  const center = size / 2;
  const radius = size * 0.39;
  // Undo the composing preset's camera tilt, then reproject the deformed orb.
  const tilt = 0.3;
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const gather = ((1 - Math.cos(6 * phase)) * 0.5) ** 4;

  for (const dot of dots) {
    const x = dot.x - center;
    const projectedY = center - dot.y;
    const y = projectedY * cosTilt + dot.z * sinTilt;
    const z = -projectedY * sinTilt + dot.z * cosTilt;
    const latitude = y / radius;

    // Turning each height through a different angle bends a dotted column
    // around the shell without changing its distance from the center.
    const wrap =
      connecting *
        ((1.03 + 0.26 * Math.sin(7 * phase)) * latitude +
          0.19 * Math.sin(3 * latitude - 7 * phase)) +
      error * (0.16 + 0.32 * gather) * Math.sin(Math.PI * latitude);
    const sinWrap = Math.sin(wrap);
    const cosWrap = Math.cos(wrap);
    const waist =
      1 - error * (0.07 + 0.17 * gather) * (1 - 0.65 * latitude ** 2);
    const shapedX = (x * cosWrap + z * sinWrap) * waist;
    const shapedZ = (-x * sinWrap + z * cosWrap) * waist;
    const wave = active * Math.sin((x / radius) * 4.4 - phase * 10);
    const shapedY = y * (1 + wave * 0.12 + error * 0.018 * gather);

    dot.x = center + shapedX;
    dot.y = center - (shapedY * cosTilt - shapedZ * sinTilt);
    dot.z = shapedY * sinTilt + shapedZ * cosTilt;
  }

  dots.sort((a, b) => a.z - b.z);
}

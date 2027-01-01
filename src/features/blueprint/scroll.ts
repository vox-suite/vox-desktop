import type { Step } from "./document.ts";

// Vox already supplies a timing budget per step. Map that budget to native
// scroll distance once, never to a wall clock or a device-specific wheel delta.
export function arrange(steps: Step[]) {
  let end = 0;
  return steps.map((step, i) => {
    const start = end;
    const units =
      step.ms ?? (step.scene ? 6000 : step.angle == null ? 3200 : 2400);
    const motion = Math.max(96, Math.round(units / 8));
    const caption = step.note
      ? step.text_ms == null
        ? motion
        : Math.round(step.text_ms / 8)
      : 0;
    end += Math.max(motion, caption);
    const angle = step.angle;
    const before = steps[i - 1]?.angle,
      after = steps[i + 1]?.angle;
    const from =
      angle != null && before != null && before < angle
        ? (before + angle) / 2
        : 0;
    const to =
      angle != null && after != null && after > angle
        ? (angle + after) / 2
        : 720;
    return { step, start, end, motion, caption, from, to };
  });
}
export function locate(segments: ReturnType<typeof arrange>, offset: number) {
  let lo = 0,
    hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offset < segments[mid].end) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

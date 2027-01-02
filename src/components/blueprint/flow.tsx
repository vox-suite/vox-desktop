import type { Scene } from "@/features/blueprint/scene";

export const cold = "var(--bp-cold)",
  hot = "var(--bp-hot)",
  fluid = "var(--bp-fluid)",
  fuel = "var(--bp-fuel)";
const colors = {
  air: cold,
  fuel,
  heat: hot,
  liquid: fluid,
  vapor: cold,
  current: fuel,
};

// All streams use the same absolute time as their mechanism, including
// reverse scrubbing, voice interruptions, and restored sessions.
export function Stream({
  d,
  color,
  t,
  width = 3,
  spacing = 18,
  dash = 2,
  speed = 8,
}: {
  d: string;
  color: string;
  t: number;
  width?: number;
  spacing?: number;
  dash?: number;
  speed?: number;
}) {
  return (
    <path
      d={d}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      fill="none"
      strokeDasharray={dash + " " + (spacing - dash)}
      strokeDashoffset={-spacing * speed * t}
    />
  );
}

export function Flow({
  row,
  t,
}: {
  row: Extract<Scene[number], ["flow", ...unknown[]]>;
  t: number;
}) {
  const [, kind, points] = row;
  const d = "M" + points.map((p) => p.join(" ")).join("L");
  const end = points.at(-1)!;
  const [x, y] = points
    .slice()
    .reverse()
    .find((p) => p[0] !== end[0] || p[1] !== end[1])!;
  const deg = (Math.atan2(end[1] - y, end[0] - x) * 180) / Math.PI;
  const color = colors[kind];
  return (
    <g data-flow={kind}>
      <path d={d} stroke={color} strokeWidth={5} opacity={0.17} />
      <Stream
        d={d}
        color={color}
        t={t}
        dash={kind === "fuel" ? 0.2 : 6}
        spacing={kind === "fuel" ? 9 : 22}
      />
      <path
        d="M-9 -5L0 0L-9 5"
        stroke={color}
        strokeWidth={2.5}
        transform={`translate(${end.join(" ")}) rotate(${deg})`}
      />
    </g>
  );
}

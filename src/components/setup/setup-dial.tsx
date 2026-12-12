import { agentDialRadius, type Operation } from "./setup-model";

const radius = agentDialRadius;
const ringRadius = 85;

export function SetupDial({
  counts,
  muted,
}: {
  counts: { kind: Operation; count: number }[];
  muted?: boolean;
}) {
  const visible = counts.filter(({ count }) => count > 0);
  const total = visible.reduce((sum, { count }) => sum + count, 0);
  const gap = visible.length === 1 ? 0 : 1.5;
  const segments = [];
  let start = 0;
  for (const { kind, count } of visible) {
    const length = (count / total) * (100 - gap * visible.length);
    segments.push({ kind, start, length });
    start += length + gap;
  }

  return (
    <svg
      className={muted ? "setup-dial setup-dial-muted" : "setup-dial"}
      viewBox={`-${radius} -${radius} ${radius * 2} ${radius * 2}`}
      width={radius * 2}
      height={radius * 2}
      style={{ left: -radius, top: -radius }}
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" transform="rotate(-90)">
        <circle className="setup-dial-track" r={ringRadius} strokeWidth={9} />
        {segments.map(({ kind, start, length }) => (
          <circle
            key={kind}
            className="setup-dial-segment"
            data-wire={kind}
            r={ringRadius}
            strokeWidth={9}
            pathLength={100}
            strokeDasharray={`${length} ${100 - length}`}
            strokeDashoffset={-start}
          />
        ))}
      </g>
    </svg>
  );
}

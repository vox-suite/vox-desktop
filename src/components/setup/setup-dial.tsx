import { agentDialRadius, type WireCategory } from "./setup-model";

const radius = agentDialRadius;
const ticks = Array.from({ length: 96 }, (_, index) => index * 3.75);

export function SetupDial({
  counts,
  highlighted,
}: {
  counts: { kind: WireCategory; count: number }[];
  highlighted?: WireCategory;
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
      className="setup-dial"
      viewBox={`-${radius} -${radius} ${radius * 2} ${radius * 2}`}
      width={radius * 2}
      height={radius * 2}
      style={{ left: -radius, top: -radius }}
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" className="setup-dial-guides">
        <circle r={156} strokeDasharray="2 5" />
        <circle r={145} />
        <circle r={129} strokeDasharray="10 4 2 4" />
        <circle r={103} />
        <circle r={69} strokeDasharray="2 5" />
        <path d="M-162 0h324M0-162v324" />
      </g>
      <g fill="none" transform="rotate(-90)">
        <circle className="setup-dial-track" r={116} strokeWidth={23} />
        {segments.map(({ kind, start, length }) => (
          <circle
            key={kind}
            className="setup-dial-segment"
            data-wire={kind}
            data-highlight={highlighted ? kind === highlighted : undefined}
            r={116}
            strokeWidth={23}
            pathLength={100}
            strokeDasharray={`${length} ${100 - length}`}
            strokeDashoffset={-start}
          />
        ))}
        <circle
          className="setup-dial-accent"
          r={85}
          strokeWidth={4}
          pathLength={360}
          strokeDasharray="104 256"
          strokeDashoffset={119}
        />
      </g>
      <g className="setup-dial-ticks">
        {ticks.map((angle, index) => (
          <path
            key={angle}
            d={index % 8 === 0 ? "M0-141v13m0 26v13" : "M0-138v4m0 45v10"}
            transform={`rotate(${angle})`}
          />
        ))}
      </g>
      <g className="setup-dial-guides" fill="none">
        <path d="M-148-118h27v-20m242 0v20h27m0 236h-27v20m-242 0v-20h-27" />
      </g>
    </svg>
  );
}

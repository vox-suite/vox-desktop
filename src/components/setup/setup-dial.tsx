import {
  agentDialRadius,
  orbitArc,
  orbitPoint,
  type SetupNode,
} from "./setup-model";

const radius = agentDialRadius;
const ticks = Array.from({ length: 96 }, (_, index) => index * 3.75);

export function SetupDial() {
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

export function SetupOrbits({ nodes }: { nodes: SetupNode[] }) {
  const orbitalNodes = nodes.filter(({ data }) => data.angle !== undefined);
  return (
    <svg className="setup-orbits" aria-hidden="true" focusable="false">
      {Array.from(
        new Set(
          orbitalNodes.map(({ position }) =>
            Math.round(Math.hypot(position.x, position.y)),
          ),
        ),
      ).map((r) => (
        <g key={r}>
          <circle className="setup-orbit-track" r={r} />
          <circle className="setup-orbit-ticks" r={r + 13} pathLength={360} />
          <circle className="setup-orbit-guide" r={r - 27} />
        </g>
      ))}
      {orbitalNodes
        .filter(({ data }) => data.module.kind === "core")
        .map(({ id, position, data }) => {
          const radius = Math.hypot(position.x, position.y);
          const angle = data.angle!;
          const start = orbitPoint(radius, angle - 21);
          return (
            <path
              key={id}
              className="setup-orbit-segment"
              data-orbit-core={id}
              d={`M ${start.x} ${start.y} ${orbitArc(radius, angle - 21, 42)}`}
            />
          );
        })}
    </svg>
  );
}

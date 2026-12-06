import { useId } from "react";

export function SetupDither() {
  const id = useId();

  return (
    <svg
      className="setup-dither"
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
    >
      <defs>
        <pattern id={id} width={12} height={12} patternUnits="userSpaceOnUse">
          <g fill="currentColor">
            <rect width={2} height={2} opacity={0.065} />
            <rect x={6} y={6} width={2} height={2} opacity={0.028} />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

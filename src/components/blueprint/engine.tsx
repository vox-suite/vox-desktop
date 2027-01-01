import { memo, useId } from "react";
import { strokes } from "@/features/blueprint/sheets";

// Ideal slider-crank geometry, in drawing units. Zero is top dead center.
export const EngineSection = memo(function EngineSection({
  angle,
}: {
  angle: number;
}) {
  const key = useId().replaceAll(":", "");
  const radians = (angle * Math.PI) / 180;
  const dx = 40 * Math.sin(radians);
  const dy = -40 * Math.cos(radians);
  const crank = 268 + dy;
  const pin = crank - Math.sqrt(125 ** 2 - dx ** 2);
  const lean = (-Math.asin(dx / 125) * 180) / Math.PI;
  const phase = Math.floor(angle / 180);
  const direction = phase % 2 ? -1 : 1;
  const hatch = "url(#h" + key + ")";
  const marker = "url(#a" + key + ")";
  return (
    <svg
      viewBox="0 0 620 360"
      className="bp-engine"
      role="img"
      aria-label={
        strokes[phase] +
        " section at " +
        angle.toFixed(1) +
        " crank degrees. Piston moving " +
        (direction > 0 ? "down" : "up") +
        ". " +
        [
          "Intake valve open.",
          "Both valves closed.",
          "Both valves closed.",
          "Exhaust valve open.",
        ][phase]
      }
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    >
      <defs>
        <pattern
          id={"h" + key}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 5L5 0"
            stroke="currentColor"
            opacity=".52"
            strokeWidth=".8"
          />
        </pattern>
        <marker
          id={"a" + key}
          markerWidth="6"
          markerHeight="6"
          refX="5"
          refY="3"
          orient="auto-start-reverse"
        >
          <path d="M0 0L6 3L0 6Z" fill="var(--bp-line)" stroke="none" />
        </marker>
      </defs>
      <g transform="translate(302 0)">
        <path
          d="M0 4V344M-110 268H110M-100 103H100M-100 183H100"
          strokeDasharray="9 4 2 4"
          opacity=".42"
        />
        <circle cy="268" r="69" strokeDasharray="3 4" opacity=".5" />
        <circle cy="268" r="62" />
        <circle cy="268" r="57" />
        <circle cy="268" r="40" strokeDasharray="4 4" />
        <path
          d="M-61 55H61V178H-61Z"
          fill="var(--bp-line)"
          fillOpacity=".05"
          stroke="none"
        />
        <rect
          x="-60"
          y="55"
          width="120"
          height={pin - 80}
          stroke="none"
          fill="var(--bp-line)"
          opacity={phase === 2 ? 0.24 : 0.1}
        />
        {[-1, 1].map((side) => {
          const open = side === -1 ? phase === 0 : phase === 3;
          return (
            <g key={side} transform={"scale(" + side + " 1)"}>
              <path
                d="M8 28H21V55H8ZM47 28H79V35H57Q46 35 46 44V55H94V201L72 226H61V55H47ZM61 63H67V209H61"
                fill={hatch}
                fillRule="evenodd"
              />
              <path d="M61 55V209M68 62V221M61 55H47M21 55H8M61 48H89M73 55V77M73 83V98M73 104V120M73 126V141" />
              <path d="M0 55H21M39 27V40Q39 47 47 48H94M29 26V40Q29 50 21 55" />
              <g
                transform={"translate(0 " + (open ? 9 : 0) + ")"}
                fill="var(--bp-sheet)"
              >
                <path d="M31 4H37V42L47 53V55H21V53L31 42Z" />
                <path d="M24 4H44V8H24Z M25 10L43 12L25 15L43 18L25 21L43 24" />
              </g>
              {open && (
                <path
                  d={
                    side === -1
                      ? "M92 42H61Q44 42 46 57L54 70"
                      : "M54 70L46 57Q44 42 61 42H92"
                  }
                  stroke="var(--bp-line)"
                  strokeWidth="2.5"
                  markerEnd={marker}
                />
              )}
            </g>
          );
        })}
        <path d="M-8 28H8V54H-8Z M-5 14H5V28H-5Z M-3 54V60H3V54M-7 18H7M-7 22H7M-7 25H7M-8 34H8M-8 39H8M-8 44H8" />
        <g
          transform={"translate(0 268) rotate(" + angle + ")"}
          fill="var(--bp-paper)"
        >
          <path d="M-13 -40Q0 -63 13 -40L19 13L36 36Q0 67 -36 36L-19 13Z" />
          <circle r="15" />
          <circle r="10" />
        </g>
        <g
          transform={"translate(0 " + pin + ") rotate(" + lean + ")"}
          fill="var(--bp-paper)"
        >
          <path d="M-8 0L-12 110A19 19 0 1 0 12 110L8 0Z" />
          <path d="M-4 18H4L7 102H-7Z" fill={hatch} />
          <circle cy="125" r="14" />
          <circle cy="125" r="10" />
        </g>
        <g transform={"translate(0 " + pin + ")"}>
          <path
            d="M-59 -25H59V25H39Q0 2 -39 25H-59Z"
            fill="var(--bp-paper)"
            strokeWidth="2"
          />
          <path d="M-59 -20H59M-59 -16H59M-59 -10H59M-51 -7V21M51 -7V21" />
          <circle r="12" />
          <circle r="8" fill={hatch} />
          <path
            d={"M-31 0v" + direction * 18}
            stroke="var(--bp-line)"
            strokeWidth="2.5"
            markerEnd={marker}
          />
        </g>
        <path
          d="M109 103V183"
          stroke="var(--bp-line)"
          markerStart={marker}
          markerEnd={marker}
        />
        <path d="M100 103H120M100 183H120" />
        <path
          d="M-75 269A75 75 0 0 1 -56 218"
          strokeWidth="2"
          markerEnd={marker}
          stroke="var(--bp-line)"
        />
      </g>
      {(
        [
          ["Intake", 268, 39, 34, 39],
          ["Exhaust", 336, 38, 584, 38],
          ["Piston", 248, pin, 34, 128],
          ["Stroke", 411, 143, 584, 143],
          ["Connecting rod", 302 + dx / 2, (pin + crank) / 2, 34, 206],
          ["Crankpin", 302 + dx, crank, 584, 241],
          ["Flywheel", 254, 308, 34, 315],
        ] as const
      ).map(([name, x, y, tx, ty]) => (
        <g key={name}>
          <path
            d={
              "M" +
              tx +
              " " +
              ty +
              "H" +
              (tx < 302 ? 175 : 456) +
              "L" +
              x +
              " " +
              y
            }
            strokeWidth=".9"
            stroke="var(--bp-line)"
          />
          <circle cx={x} cy={y} r="2.7" fill="var(--bp-line)" />
          <text
            x={tx}
            y={ty - 7}
            fontSize="14"
            textAnchor={tx < 302 ? "start" : "end"}
            stroke="none"
            fill="currentColor"
          >
            {name}
          </text>
        </g>
      ))}
      <text
        x="585"
        y="321"
        textAnchor="end"
        stroke="none"
        fill="currentColor"
        fontSize="18"
        fontFamily="var(--font-mono)"
      >
        {angle.toFixed(1)}°
      </text>
    </svg>
  );
});

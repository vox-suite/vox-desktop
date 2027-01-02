import { useId } from "react";
import { Stream, cold, hot, fluid, fuel } from "./flow";
import type { Scene } from "@/features/blueprint/scene";

type Phase = Extract<Scene[number], ["section", "cooling", string]>[2];
const paper = "var(--bp-sheet)",
  ink = "var(--bp-ink)",
  wall = "var(--bp-line)";

function Pipe({
  d,
  color,
  t,
  dense = false,
}: {
  d: string;
  color: string;
  t: number;
  dense?: boolean;
}) {
  return (
    <g>
      <path d={d} strokeWidth="14" stroke={wall} />
      <path d={d} strokeWidth="12" stroke={paper} />
      <path d={d} strokeWidth="11" stroke={color} opacity=".16" />
      <Stream
        d={d}
        color={color}
        t={t}
        width={dense ? 5 : 4}
        dash={dense ? 9 : 0.5}
        spacing={dense ? 16 : 19}
        speed={dense ? 5 : 8}
      />
    </g>
  );
}

function Label({
  x,
  y,
  text,
  color = ink,
  small = false,
}: {
  x: number;
  y: number;
  text: string;
  color?: string;
  small?: boolean;
}) {
  return (
    <text
      x={x}
      y={y}
      fill={color}
      data-detail={small}
      fontSize={small ? 14 : 17}
      fontWeight={small ? 500 : 650}
      stroke={paper}
      strokeWidth="4"
      paintOrder="stroke"
      textAnchor="middle"
    >
      {text}
    </text>
  );
}

// Same winding traversed in opposite directions. Vapor enters the high side,
// liquid leaves it. The low side boils the mixture back to vapor.
function Coil({
  evaporating,
  t,
  gradient,
}: {
  evaporating: boolean;
  t: number;
  gradient: string;
}) {
  const d =
    "M0 -100V-85H37a14 14 0 0 1 0 28H-37a14 14 0 0 0 0 28H37a14 14 0 0 1 0 28H-37a14 14 0 0 0 0 28H37a14 14 0 0 1 0 28H-37a14 14 0 0 0 0 28H0V100";
  return (
    <g transform={`translate(${evaporating ? 128 : 592} 205)`}>
      <g transform={evaporating ? "rotate(180)" : undefined}>
        {Array.from({ length: 15 }, (_, i) => (
          <rect
            key={i}
            x={i * 6 - 43}
            y="-95"
            width="2"
            height="190"
            rx="1"
            stroke={wall}
            strokeWidth=".7"
            fill={paper}
            opacity=".6"
          />
        ))}
        <Pipe d={d} t={t} color={gradient} />
        <path
          d="M-7 -63L0 -57L-7 -51M-7 49L0 55L-7 61"
          transform="scale(-1 1)"
          stroke={ink}
          strokeWidth="2"
        />
      </g>
      <g transform={`translate(${evaporating ? -100 : 100} 0)`}>
        {[-56, 0, 56].map((y) => (
          <g key={y} transform={`translate(0 ${y})`}>
            <path
              d="M-21 0q6 -7 12 0t12 0t12 0m-5 -6l6 6 -6 6"
              stroke={hot}
              opacity=".62"
            />
            <Stream
              d="M-21 0q6 -7 12 0t12 0t12 0"
              t={t}
              color={hot}
              spacing={16}
              width={3.5}
            />
          </g>
        ))}
      </g>
      <g transform={`translate(${evaporating ? 98 : -98} 0)`}>
        <circle r="32" opacity=".6" />
        <circle r="29" strokeDasharray="3 3" opacity=".5" />
        <g transform={`rotate(${t * 720})`}>
          {[0, 90, 180, 270].map((a) => (
            <path
              key={a}
              d="M0 -4C-11 -13 -7 -27 6 -26Q22 -23 10 -14L3 -3Z"
              transform={`rotate(${a})`}
              fill={wall}
              fillOpacity=".25"
            />
          ))}
        </g>
        <circle r="5" fill={paper} />
      </g>
    </g>
  );
}

function Compressor({ t, hatch }: { t: number; hatch: string }) {
  // One idealized suction/compression cycle per crank revolution.
  const a = 2 * Math.PI * t,
    x = 24 * Math.sin(a),
    y = 198 - 24 * Math.cos(a);
  const pin = y - Math.sqrt(82 ** 2 - x ** 2),
    crown = pin - 12;
  const inlet = t > 0 && t < 0.5,
    outlet = t > 0.83;
  const charge =
    t <= 0.5
      ? cold
      : `color-mix(in srgb, ${hot} ${Math.min(100, (t - 0.5) * 300)}%, ${cold})`;
  return (
    <g transform="translate(360 0)" data-inlet={inlet} data-outlet={outlet}>
      <path d="M-54 49H54V159L34 179H-34L-54 159Z" fill={paper} />
      <path d="M-54 67H-44V149L-54 159ZM54 67H44V149L54 159Z" fill={hatch} />
      <circle cy="198" r="36" fill={paper} />
      <circle cy="198" r="32" />
      <circle cy="198" r="24" strokeDasharray="3 4" opacity=".4" />
      <path d="M0 45V242" strokeDasharray="7 4 2 4" opacity=".4" />
      <g transform={`rotate(${360 * t} 0 198)`} fill={wall}>
        <path
          d="M-7 174a7 7 0 0 1 14 0L12 214Q0 231 -12 214Z"
          fillOpacity=".32"
        />
        <circle cy="198" r="8" fill={paper} />
      </g>
      <g
        transform={`translate(0 ${pin}) rotate(${(-Math.asin(x / 82) * 180) / Math.PI})`}
        fill={paper}
      >
        <path d="M-5 0L-7 75a10 10 0 1 0 14 0L5 0Z" />
        <circle cy="82" r="6" fill={hatch} />
        <path d="M0 17V67" strokeWidth="4" stroke={wall} />
      </g>
      <rect
        x="-44"
        y="68"
        width="88"
        height={crown - 68}
        fill={charge}
        stroke="none"
        opacity=".2"
      />
      {Array.from({ length: 22 }, (_, i) => (
        <circle
          key={i}
          r="1.6"
          stroke="none"
          fill={charge}
          cx={-37 + ((i * 29) % 74) + 3 * Math.cos(i + a)}
          cy={71 + (crown - 74) * (0.5 + 0.44 * Math.sin(i * 11 + a))}
          opacity={
            inlet
              ? Math.max(0, Math.min(1, t * 6 - i / 14))
              : outlet
                ? Math.max(0.15, 1 - (t - 0.83) * 5)
                : 1
          }
        />
      ))}
      <g transform={`translate(0 ${pin})`} fill={paper}>
        <path d="M-43 -12H43V13H26Q0 4 -26 13H-43Z" strokeWidth="2" />
        <path d="M-43 -7H43M-43 -4H43" />
        <circle r="5" fill={hatch} />
      </g>
      <path d="M-58 51H-16V67H-56ZM58 51H16V67H56Z" fill={hatch} />
      {[-1, 1].map((side) => {
        const open = side < 0 ? inlet : outlet;
        return (
          <g key={side} transform={`scale(${side} 1)`}>
            <path d="M56 58H26V68" strokeWidth="10" stroke={paper} />
            {open && (
              <Stream
                d={side < 0 ? "M57 58H26V66L14 77" : "M14 77L26 66V58H57"}
                color={side < 0 ? cold : hot}
                t={t}
                speed={9}
              />
            )}
            <path
              d="M17 68H35"
              strokeWidth="3"
              transform={`rotate(${open ? side * 22 : 0} 35 68)`}
              stroke={side < 0 ? cold : hot}
            />
          </g>
        );
      })}
      <path
        d="M-45 202a45 45 0 0 1 15 -37m-11 2 11 -2 -3 11"
        stroke={fuel}
        strokeWidth="2"
      />
    </g>
  );
}

export function CoolingSection({
  phase,
  progress,
}: {
  phase: Phase;
  progress: number;
}) {
  const id = useId().replaceAll(":", "");
  const t = progress * 2,
    hatch = `url(#${id}wall)`;
  const focus = (name: Phase) => (phase === "all" || phase === name ? 1 : 0.55);
  return (
    <svg
      className="bp-engine bp-vector"
      data-section="cooling"
      data-phase={phase}
      role="img"
      aria-label={`Vapor compression circuit, focus on ${phase}. The compressor drives vapor to the condenser. Liquid expands through a restriction and absorbs heat in the evaporator before returning.`}
      viewBox="0 0 720 420"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <pattern
          id={id + "wall"}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <path d="M0 5L5 0" stroke={wall} strokeWidth=".8" />
        </pattern>
        {[hot, fluid].map((color, i) => (
          <linearGradient id={id + i} key={color} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={color} />
            <stop offset="1" stopColor={i ? cold : fluid} />
          </linearGradient>
        ))}
      </defs>
      <Pipe d="M128 105V76Q128 58 146 58H306" t={t} color={cold} />
      <Pipe d="M414 58H574Q592 58 592 76V105" t={t} color={hot} />
      <Pipe d="M592 305V333Q592 351 574 351H413" t={t} color={fluid} dense />
      <Pipe d="M307 351H146Q128 351 128 333V305" t={t} color={cold} />
      {[195, 520].map((x) => (
        <path
          key={x}
          d={`M${x} 52l7 6 -7 6M${x + 7} 345l-7 6 7 6`}
          strokeWidth="2.4"
        />
      ))}
      <Label x={203} y={40} text="Cool vapor" color={cold} small />
      <Label x={517} y={40} text="Hot vapor" color={hot} small />
      <Label x={203} y={383} text="Cold mixture" color={cold} small />
      <Label x={517} y={383} text="Liquid" color={fluid} small />
      <g opacity={focus("compressor")}>
        <Label x={360} y={24} text="Compressor" />
        <Compressor t={t % 1} hatch={hatch} />
        <Label x={360} y={258} text="Work in" color={fuel} small />
      </g>
      {[true, false].map((left) => (
        <g
          key={String(left)}
          opacity={focus(left ? "evaporator" : "condenser")}
        >
          <Coil
            evaporating={left}
            t={t}
            gradient={`url(#${id + (left ? 1 : 0)})`}
          />
          <Label
            x={left ? 75 : 645}
            y={92}
            text={left ? "Evaporator" : "Condenser"}
          />
          <Label
            x={left ? 53 : 667}
            y={316}
            text={left ? "Heat in" : "Heat out"}
            color={hot}
            small
          />
        </g>
      ))}
      <g opacity={focus("valve")} transform="translate(360 351)">
        <path d="M-53 -11H-15L-4 -32H4L15 -11H53V11H-53Z" fill={paper} />
        <path
          d="M-53 -11H-15L-8 -5H-53ZM53 -11H15L8 -5H53ZM-53 6H-14L0 1L14 6H53V11H-53Z"
          fill={hatch}
        />
        <path d="M-4 -43H4V-7L0 -1L-4 -7ZM-13 -43H13V-48H-13Z" fill={paper} />
        <path d="M-11 -37L11 -34 -11 -31 11 -28 -11 -25 11 -22 -11 -19" />
        <Stream
          d="M53 0H13L2 1"
          t={t}
          color={fluid}
          width={4}
          spacing={12}
          dash={7}
        />
        {[-4, 0, 4].map((y) => (
          <Stream
            key={y}
            d={`M-2 1L-44 ${y}H-52`}
            t={t + y * 0.018}
            color={cold}
            width={2}
            spacing={13}
            dash={0.5}
            speed={9}
          />
        ))}
        <Label x={0} y={48} text="Expansion valve" />
      </g>
    </svg>
  );
}

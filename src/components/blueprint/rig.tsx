import { useId, useMemo } from "react";
import {
  section,
  pose,
  type Piece,
  type Assembly,
} from "@/features/blueprint/rig";
import { cold, hot, fluid, fuel, Stream } from "./flow";

const wall = "var(--bp-line)",
  paper = "var(--bp-sheet)",
  ink = "var(--bp-ink)";
const palette = {
  air: cold,
  liquid: fluid,
  heat: hot,
  current: fuel,
  vapor: cold,
  fuel,
  none: wall,
};
const sides = [-1, 1];

// Fixed guides alternate with blades rotating about the shaft. The projected
// blade roots pass behind the drum on the far side of each revolution.
function Blades({ part, t }: { part: Piece; t: number }) {
  const { w, a, b, kind, medium } = part;
  const count = kind === "stack" ? 3 : 1;
  const pitch = w / count,
    chord = Math.min(20, pitch * 0.36);
  const phase = pose(t).phase;
  const accent = palette[medium];
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const x = pitch * (i + 0.37);
        const r = a + ((b - a) * x) / w - 2;
        const guide = Math.min(pitch * 0.45, chord * 1.55);
        const h = a + ((b - a) * (x + guide)) / w;
        return (
          <g key={i} transform={`translate(${x} 0)`}>
            {sides.map((s) => (
              <g
                key={s}
                transform={`translate(${guide} 0) scale(1 ${s})`}
                fill={paper}
              >
                <path
                  d={`M${-chord * 0.42} ${h}h${chord * 0.8}Q0 ${h * 0.46} ${chord * 0.42} 17Q${-chord * 0.44} ${h * 0.52} ${-chord * 0.42} ${h}Z`}
                  stroke={wall}
                />
                <path d={`M${-chord * 0.5} ${h}h${chord}v-3h${-chord}Z`} />
              </g>
            ))}
            {Array.from({ length: 10 }, (_, j) => {
              const theta = phase + i * 0.28 + (j * Math.PI) / 5;
              const depth = Math.cos(theta),
                y = Math.sin(theta) * r;
              if (depth < -0.32) return null;
              const edge = j === 1 || j === 6;
              return (
                <g key={j} transform={`scale(${chord} 1)`}>
                  <path
                    d={`M-.55 0Q-.22 ${y * 0.46} -.16 ${y}h.78Q.22 ${y * 0.48} .24 0Z`}
                    vectorEffect="non-scaling-stroke"
                    fill={
                      edge
                        ? accent
                        : "color-mix(in srgb, var(--bp-line) 32%, var(--bp-sheet))"
                    }
                    stroke={edge ? accent : ink}
                    opacity={0.78 + depth * 0.2}
                  />
                </g>
              );
            })}
            <rect
              x={-chord * 0.82}
              y="-15"
              width={chord * 1.5}
              height="30"
              rx="3"
              fill={paper}
            />
            <path
              d={`M${-chord * 0.6} -13v26M${chord * 0.45} -13v26`}
              stroke={wall}
            />
          </g>
        );
      })}
    </>
  );
}

function Injector({ part, t }: { part: Piece; t: number }) {
  const { w, a, b, kind } = part;
  const burning = kind === "burner";
  const nozzle = w * 0.14;
  const r = (a * 0.75 + b * 0.25) * 0.5 + (burning ? 6 : 0);
  const spread = Math.min(a, b) * (burning ? 0.25 : 0.28);
  const end = b * 0.5 + (burning ? 6 : 0);
  return (
    <>
      {sides.map((side) => (
        <g transform={`scale(1 ${side})`} key={side}>
          {burning &&
            sides.map((s) => (
              <path
                key={s}
                d={`M${nozzle + 6} ${r + s * 6} Q${w * 0.28} ${r + s * spread * 1.75} ${w * 0.48} ${(r + end) / 2 + s * spread * 1.34} L${w * 0.98} ${end + s * spread * 0.96}`}
                stroke={ink}
                strokeWidth="2"
                strokeDasharray="9 3"
              />
            ))}
          <path
            d={`M${nozzle} ${a + 23}V${r + 4}q0 -4 4 -4h6`}
            stroke={ink}
            strokeWidth="6"
          />
          <path
            d={`M${nozzle} ${a + 23}V${r + 4}q0 -4 4 -4h6`}
            stroke={paper}
            strokeWidth="4"
          />
          <path
            d={`M${nozzle} ${a + 23}V${r + 4}q0 -4 4 -4h6`}
            stroke={fuel}
            strokeWidth="2.5"
          />
          <path
            d={`M${nozzle - 5} ${a + 14}h10v4h-10Z M${nozzle + 3} ${r - 4}h6l4 3v2l-4 3h-6Z`}
            fill={paper}
            stroke={fuel}
          />
          {[-1, 0, 1].map((j) => (
            <Stream
              key={j}
              d={`M${nozzle + 14} ${r}L${w * 0.62} ${(r + end) / 2 + j * spread * 0.7}`}
              color={fuel}
              t={t + j * 0.025}
              width={2}
              spacing={6}
              speed={12}
              dash={0.3}
            />
          ))}
          {burning &&
            [0, 1, 2].map((j) => {
              const x = w * 0.39 + j * 0.9;
              const tip =
                w *
                (0.93 -
                  0.12 * j +
                  0.045 *
                    Math.sin((t * 9 + j * 0.21 + side * 0.1) * 2 * Math.PI));
              const h = spread * (1 - j * 0.26);
              const mid = (r + end) / 2;
              return (
                <path
                  key={j}
                  d={`M${x} ${mid}Q${w * 0.47} ${mid - h * 1.65} ${w * 0.64} ${mid - h * 0.67}T${tip} ${end}Q${w * 0.75} ${mid + h * 0.26} ${w * 0.61} ${mid + h * 0.77}T${x} ${mid}Z`}
                  fill={j === 0 ? hot : j === 1 ? fuel : "#fff3bf"}
                  fillOpacity={j === 0 ? 0.9 : 0.92}
                  stroke="none"
                />
              );
            })}
        </g>
      ))}
    </>
  );
}

function Actuator({ part, t }: { part: Piece; t: number }) {
  const { w, a, b, kind } = part;
  const { lift, piston, crankX, crankY } = pose(t);
  const r = Math.min(a, b);
  if (kind === "piston") {
    const scale = Math.min(w, 5 * r),
      x = scale * (0.2 + crankX),
      y = scale * crankY,
      head = scale * piston;
    return (
      <g fill={paper}>
        <circle cx={0.2 * scale} r={0.15 * scale} />
        <path d={`M${x} ${y}L${head} 0`} strokeWidth="4" />
        <circle cx={x} cy={y} r="3" stroke={fuel} />
        <rect x={head - 5} y={-r + 2} width="10" height={2 * r - 4} rx="1" />
        <path d={`M${head + 2} ${2 - r}V${r - 2}`} stroke={wall} />
      </g>
    );
  }
  if (kind === "valve")
    return (
      <g transform={`translate(${w / 2} 0)`}>
        <path
          d={`M0 ${-r - 14}V${r + 14}`}
          stroke={wall}
          strokeDasharray="2 3"
        />
        <path
          d={`M-4 ${-r - 12}h8V${r - lift * 1.8 * r}h-8Z`}
          fill={paper}
          stroke={fuel}
        />
        <circle r="3" fill={ink} />
      </g>
    );
  const length = kind === "spring" ? w * (0.64 + lift * 0.3) : w;
  const samples = Array.from({ length: 101 }, (_, i) => {
    const u = i / 100;
    const y =
      kind === "wave"
        ? Math.sin((u * 2 - t * 4) * 2 * Math.PI)
        : Math.sin(u * 12 * Math.PI);
    return [length * u, y * (a + (b - a) * u) * 0.64].join(",");
  });
  const d = "M" + samples.join("L");
  return (
    <g>
      <path d={d} stroke={kind === "coil" ? fuel : ink} strokeWidth="1.8" />
      {kind === "spring" ? (
        <path d={`M${length} ${-r}v${2 * r}`} strokeWidth="4" />
      ) : kind === "coil" ? (
        <Stream d={d} t={t} color={paper} spacing={14} speed={10} width={2} />
      ) : null}
    </g>
  );
}

function profile({ a, b }: Piece, inlet: boolean, outlet: boolean) {
  const c1 = inlet ? a - 8 : outlet ? a * 0.92 : (2 * a + b) / 3;
  const c2 = outlet ? Math.min(a, b) * 0.87 : (a + 2 * b) / 3;
  return { c1, c2, midpoint: (a + 3 * c1 + 3 * c2 + b) / 8 };
}

// The casing, walls and streamlines use the same control points. A duct
// can transition to a rounded intake or a throat before an expanding exit.
function Passage({
  part: p,
  t,
  hatch,
  active,
  first,
  last,
  axial,
  gradient,
}: {
  part: Piece;
  t: number;
  hatch: string;
  active: boolean;
  first: boolean;
  last: boolean;
  axial: boolean;
  gradient: string;
}) {
  const { kind, w, a, b, medium } = p;
  const inlet = axial && first && kind === "duct";
  const outlet = axial && last && kind === "duct";
  const burning = kind === "burner";
  const color = burning ? hot : palette[medium];
  const tint = burning ? gradient : color;
  const port = axial ? 13 : 0;
  const start = inlet ? 0 : port,
    finish = outlet ? 0 : port;
  const { c1, c2, midpoint } = profile(p, inlet, outlet);
  const mix = (r: number, h: number, f: number) => h + (r - h) * f;
  const curve = (f: number, offset = 0, extend = false) =>
    `${extend ? `M-31 ${a * f}H0` : `M0 ${mix(a, start, f) + offset}`}C${w / 3} ${mix(c1, start, f) + offset} ${(2 * w) / 3} ${mix(c2, finish, f) + offset} ${w} ${mix(b, finish, f) + offset}`;
  const casing = `${curve(1)}L${w} ${b + (outlet ? 3 : 12)}C${(2 * w) / 3} ${c2 + (outlet ? 6 : 14)} ${w / 3} ${c1 + (inlet ? 25 : 14)} 0 ${a + (inlet ? 15 : 12)}${inlet ? `Q-12 ${a + 4} 0 ${a}` : ""}Z`;
  const flow = medium !== "none" && kind !== "piston";
  return (
    <>
      {sides.map((s) => (
        <g key={s} transform={`scale(1 ${s})`}>
          <path d={`${curve(1)}V0H0Z`} fill={paper} stroke="none" />
          <path
            d={`${curve(1)}V0H0Z`}
            fill={tint}
            opacity={active ? 0.24 : 0.1}
            stroke="none"
          />
          <path d={casing} fill={paper} stroke="none" />
          <path
            d={casing}
            fill={hatch}
            stroke={active ? color : wall}
            strokeWidth={active ? 1.8 : 1}
          />
          <path d={curve(1)} stroke={ink} strokeWidth="1.6" />
          <path d={curve(1, 3)} stroke={wall} />
          {!inlet && (
            <g transform={`translate(0 ${a})`}>
              <rect x="-3" width="6" height="15" rx="1" fill={paper} />
              <circle cy="8" r="1.5" fill={ink} stroke="none" />
            </g>
          )}
          {flow &&
            (burning ? [0.09, 0.91] : [0.22, 0.5, 0.78]).map((f, i) => {
              const path = curve(f, 0, inlet) + (outlet ? `l31 ${f * 4}` : "");
              return (
                <g key={i}>
                  {kind === "duct" && (
                    <path
                      d={path}
                      stroke={color}
                      strokeWidth={1.3}
                      opacity=".32"
                    />
                  )}
                  <Stream
                    d={path}
                    t={t + f * 0.15}
                    color={tint}
                    spacing={medium === "heat" ? 23 : 17}
                    speed={outlet ? 10 : 6}
                    width={active ? 3.8 : 3}
                    dash={outlet ? 10 : medium === "heat" ? 4 : 0.45}
                  />
                </g>
              );
            })}
          {flow && kind === "duct" && (
            <path
              d={`M${w * 0.5 - 4} ${midpoint / 2 + (start + finish) / 4 - 4}l5 4 -5 4`}
              strokeWidth="2.2"
              stroke={ink}
            />
          )}
        </g>
      ))}
    </>
  );
}

function Module({
  part: p,
  active,
  t,
  ...style
}: Parameters<typeof Passage>[0]) {
  const { kind } = p;
  return (
    <g
      transform={`translate(${p.x} 0)`}
      data-module={kind}
      data-active={active}
    >
      {!["spring", "coil", "wave"].includes(kind) && (
        <Passage part={p} active={active} t={t} {...style} />
      )}
      {kind === "rotor" || kind === "stack" ? (
        <Blades part={p} t={t} />
      ) : kind === "spray" || kind === "burner" ? (
        <Injector part={p} t={t} />
      ) : kind === "duct" ? null : (
        <Actuator part={p} t={t} />
      )}
    </g>
  );
}

function Drive({
  shaft: [x, end],
  t,
  axial,
  first,
  last,
  hatch,
}: {
  shaft: readonly [number, number];
  t: number;
  axial: boolean;
  first: Piece;
  last: Piece;
  hatch: string;
}) {
  const nose =
    axial && first.kind === "duct" ? Math.min(first.w * 0.72, 54) : 10;
  const tail = axial && last.kind === "duct" ? Math.min(last.w * 0.74, 62) : 10;
  const r = axial ? 12 : 5;
  const phase = pose(t).phase;
  return (
    <g data-coupling="shaft">
      <path
        d={`M${x - nose} 0Q${x - nose * 0.45} ${-r} ${x} ${-r}H${end}Q${end + tail * 0.45} ${-r} ${end + tail} 0Q${end + tail * 0.45} ${r} ${end} ${r}H${x}Q${x - nose * 0.45} ${r} ${x - nose} 0Z`}
        fill={paper}
        strokeWidth="1.45"
      />
      {axial && (
        <>
          <rect
            x={x}
            y="-10"
            width={end - x}
            height="20"
            fill={hatch}
            stroke={wall}
          />
          <rect x={x} y="-5" width={end - x} height="10" fill={paper} />
          {[x + 5, end - 5].map((cx) => (
            <g key={cx} transform={`translate(${cx} 0)`}>
              <rect x="-4" y="-13" width="8" height="26" rx="2" fill={paper} />
              {sides.map((s) => (
                <circle key={s} cy={s * 8} r="2.2" stroke={wall} />
              ))}
            </g>
          ))}
        </>
      )}
      <path
        d={`M${x} ${3 * Math.sin(phase)}H${end}`}
        stroke={fuel}
        strokeWidth="2"
      />
      {axial && end - x > 120 && (
        <g transform={`translate(${(x + end) / 2} 0)`} stroke={fuel}>
          <path
            d="M-4 -15C10 -19 10 19 -4 15l3.5 -3m-3.5 3 2.5 4"
            stroke={paper}
            strokeWidth="4"
          />
          <path
            d="M-4 -15C10 -19 10 19 -4 15l3.5 -3m-3.5 3 2.5 4"
            strokeWidth="1.75"
          />
          {Math.cos(phase) > 0 && (
            <circle
              cx={-4 + 10.5 * Math.cos(phase)}
              cy={15 * Math.sin(phase)}
              r="2"
              fill={fuel}
              stroke={paper}
            />
          )}
        </g>
      )}
    </g>
  );
}

function Nameplate({
  p,
  last,
  active,
  axial,
}: {
  p: Piece;
  last: boolean;
  active: boolean;
  axial: boolean;
}) {
  const { side, tx, w, x, a, b, label, medium, kind } = p;
  const mx = x + w / 2,
    my =
      side *
      (profile(
        p,
        axial && p.index === 1 && kind === "duct",
        axial && last && kind === "duct",
      ).midpoint +
        6);
  const tint = kind === "burner" ? hot : palette[medium];
  const line = side * 102;
  const detail =
    kind === "burner"
      ? "Fuel + air"
      : medium === "none"
        ? ""
        : {
            air:
              kind === "duct" && p.index === 1
                ? "Incoming air"
                : (kind === "stack" || kind === "rotor") && a > b
                  ? "Compressed air"
                  : "Air",
            heat: kind === "duct" && last ? "Exhaust gas" : "Hot gas",
            liquid: "Liquid",
            fuel: "Fuel",
            current: "Current",
            vapor: "Vapor",
          }[medium];
  const show = axial && detail && detail.toLowerCase() !== label.toLowerCase();
  const y = side * (show ? 131 : 120) + 5;
  return (
    <g>
      <path
        d={`M${mx} ${my} V${side * 86}L${tx} ${line}`}
        stroke={active ? tint : wall}
        strokeWidth={active ? 2 : 1}
      />
      <circle
        cx={mx}
        cy={my}
        r={active ? 4 : 2.7}
        fill={active ? tint : ink}
        stroke={paper}
      />
      <text
        x={tx}
        y={y}
        fill={active ? tint : ink}
        stroke="none"
        data-label={label.length > 12 ? "long" : "normal"}
        fontSize="17"
        textAnchor="middle"
        fontWeight={active ? 750 : 650}
        textLength={label.length >= 12 ? 132 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {label}
      </text>
      {show && (
        <text
          x={tx}
          y={side * 112 + 4}
          fontSize="13"
          fontWeight="550"
          textAnchor="middle"
          stroke="none"
          fill={kind === "burner" ? fuel : tint}
          data-detail="true"
        >
          {detail}
        </text>
      )}
    </g>
  );
}

export function Rig({ row, t }: { row: Assembly; t: number }) {
  const id = "h" + useId().replaceAll(":", "");
  const [, focus, parts, [x, y, width] = [0, 160, 600]] = row;
  const { pieces, shaft, axial } = useMemo(() => section(parts), [parts]);
  const first = pieces[0],
    last = pieces.at(-1)!;
  return (
    <g
      transform={`translate(${x} ${y}) scale(${width / 600})`}
      data-rig={focus}
      fontFamily="var(--font-sans)"
      strokeWidth={1}
      role="group"
      aria-label={
        pieces.map((p) => p.label).join(" → ") +
        (focus ? ". Focus on " + pieces[focus - 1].label : "")
      }
    >
      <defs>
        <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 4L4 0" stroke={wall} strokeWidth=".7" opacity=".75" />
        </pattern>
        <linearGradient id={id + "heat"}>
          <stop offset="0" stopColor={cold} />
          <stop offset=".28" stopColor={cold} />
          <stop offset=".52" stopColor={fuel} />
          <stop offset=".75" stopColor={hot} />
        </linearGradient>
      </defs>
      <path
        d="M10 0H590"
        stroke={wall}
        strokeDasharray="8 4 2 4"
        opacity=".55"
      />
      {!axial &&
        [first, last].map(
          (p, i) =>
            p.kind === "duct" &&
            p.medium !== "none" && (
              <g key={i}>
                {[-0.75, -0.4, 0, 0.4, 0.75].map((f, j) => {
                  const a = i ? p.x + p.w : 6,
                    b = i ? 594 : p.x;
                  const h = f * (i ? p.b : p.a);
                  return (
                    <Stream
                      key={j}
                      color={palette[p.medium]}
                      t={t + f * 0.25}
                      width={2}
                      dash={5}
                      speed={12}
                      d={`M${a} ${h}H${b}`}
                    />
                  );
                })}
              </g>
            ),
        )}
      {pieces.map((p) => (
        <Module
          key={p.index}
          part={p}
          first={p === first}
          last={p === last}
          axial={axial}
          gradient={"url(#" + id + "heat)"}
          active={focus === p.index}
          t={t}
          hatch={"url(#" + id + ")"}
        />
      ))}
      {shaft && (
        <Drive
          shaft={shaft}
          first={first}
          last={last}
          t={t}
          axial={axial}
          hatch={"url(#" + id + ")"}
        />
      )}
      {pieces.map((p) => (
        <Nameplate
          axial={axial}
          key={p.index}
          last={p === last}
          p={p}
          active={focus === p.index}
        />
      ))}
    </g>
  );
}

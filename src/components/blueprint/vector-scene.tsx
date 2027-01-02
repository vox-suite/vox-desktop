import { EngineSection } from "./engine";
import { CoolingSection } from "./cooling";
import { Rig } from "./rig";
import { Flow } from "./flow";
import { memo, useId, useMemo } from "react";
import {
  gearPath,
  rotation,
  layout,
  type Gear,
  type Scene,
  type Shape,
} from "@/features/blueprint/scene";

export function Geometry({
  item,
  marker,
  scale,
}: {
  item: Shape;
  marker: string;
  scale: number;
}) {
  if (item[0] === "polygon")
    return <polygon points={item[1].map((p) => p.join(",")).join(" ")} />;
  const [, x, y] = item;
  switch (item[0]) {
    case "line":
    case "arrow":
      return (
        <path
          d={`M${x} ${y}L${item[3]} ${item[4]}`}
          markerEnd={item[0] === "arrow" ? marker : undefined}
        />
      );
    case "circle":
      return <circle cx={x} cy={y} r={item[3]} />;
    case "box":
      return <rect x={x} y={y} width={item[3]} height={item[4]} />;
    case "curve":
      return (
        <path d={`M${x} ${y}Q${item[3]} ${item[4]} ${item[5]} ${item[6]}`} />
      );
    case "text":
      return (
        <text
          stroke="var(--bp-sheet)"
          strokeWidth={4 * scale}
          paintOrder="stroke"
          fill="currentColor"
          x={x}
          y={y}
          textAnchor="middle"
          fontSize={14 * scale}
        >
          {item[3]}
        </text>
      );
    case "dim":
      return (
        <g>
          <path
            d={`M${x} ${y}L${item[3]} ${item[4]}`}
            markerStart={marker}
            markerEnd={marker}
          />
          <text
            stroke="var(--bp-sheet)"
            strokeWidth={4 * scale}
            paintOrder="stroke"
            fill="currentColor"
            x={(x + item[3]) / 2}
            y={(y + item[4]) / 2 - 6 * scale}
            textAnchor="middle"
            fontSize={13 * scale}
          >
            {item[5]}
          </text>
        </g>
      );
  }
}

// Tooth profiles and cutouts are stable. Only their parent transform changes.
const Wheel = memo(function Wheel({ gear: g }: { gear: Gear }) {
  const r = g.radius;
  const holes = Math.max(4, Math.min(8, Math.floor(g.teeth / 6)));
  return (
    <>
      <path d={gearPath(g)} fill="var(--bp-sheet)" />
      <circle
        r={r}
        strokeDasharray={r * 0.055 + " " + r * 0.028}
        opacity=".35"
      />
      <circle r={r * 0.78} />
      <circle r={r * 0.74} opacity=".4" />
      {Array.from({ length: holes }, (_, i) => (
        <g
          key={i}
          transform={"rotate(" + (-90 + (360 * (i + 0.5)) / holes) + ")"}
        >
          <circle cx={r * 0.515} r={r * 0.158} strokeOpacity=".72" />
          <circle cx={r * 0.515} r={r * 0.139} strokeOpacity=".26" />
        </g>
      ))}
      <circle r={r * 0.27} fill="currentColor" fillOpacity=".07" />
      <circle r={r * 0.21} />
      <circle r={r * 0.125} fill="var(--bp-sheet)" />
      <path d={`M${r * 0.125} 0H${r * 0.21}`} strokeWidth={r * 0.04} />
      <path
        d={`M0 ${-r * 0.27}V${-r * 0.73}`}
        stroke="var(--vox-action)"
        strokeWidth={r * 0.032}
      />
      <circle
        cy={-r * 0.814}
        r={r * 0.029}
        fill="var(--vox-action)"
        stroke="none"
      />
    </>
  );
});
export function VectorScene({
  scene,
  label,
  progress = 0,
  reduced = false,
}: {
  scene: Scene;
  label: string;
  progress?: number;
  reduced?: boolean;
}) {
  const id = "bp" + useId().replaceAll(":", "");
  const marker = "url(#" + id + ")";
  const {
    gears,
    scale,
    viewBox,
    labels,
    annotations,
    collisions,
    top,
    left,
    right,
  } = useMemo(() => layout(scene), [scene]);
  const t = reduced ? 0 : Math.min(1, Math.max(0, progress));
  const first = scene[0];
  if (first[0] === "section") {
    if (first[1] === "cooling")
      return <CoolingSection phase={first[2]} progress={reduced ? 0.125 : t} />;
    const phase = ["intake", "compression", "power", "exhaust"].indexOf(
      first[2],
    );
    const start = Math.max(0, phase) * 180;
    const span = phase < 0 ? 720 : 180;
    return (
      <EngineSection
        angle={start + (reduced ? 90 : Math.min(span - 0.01, span * t))}
      />
    );
  }
  const primitive = (item: Shape, i: number) => (
    <Geometry key={i} item={item} marker={marker} scale={scale} />
  );
  return (
    <svg
      className="bp-engine bp-vector"
      data-static={!!labels}
      role="img"
      aria-label={label}
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.35 * scale}
      strokeLinejoin="round"
      strokeLinecap="round"
      fontFamily="var(--font-mono)"
    >
      <defs>
        <marker
          id={id}
          markerWidth="6"
          markerHeight="6"
          refX="5.5"
          refY="3"
          orient="auto-start-reverse"
        >
          <path d="M0 0L6 3L0 6Z" fill="currentColor" stroke="none" />
        </marker>
      </defs>
      {gears.map((g) => (
        <g key={g.name} transform={`translate(${g.x} ${g.y})`}>
          <g
            data-part={g.name}
            data-teeth={g.teeth}
            transform={"rotate(" + rotation(g, t) + ")"}
          >
            <Wheel gear={g} />
          </g>
          <path
            d={`M${-0.16 * g.radius} 0H${0.16 * g.radius}M0 ${-0.16 * g.radius}V${0.16 * g.radius}`}
            opacity=".45"
          />
          {g.turns !== 0 && (
            <g transform={`scale(${Math.sign(g.turns)} 1)`}>
              <path
                d={`M${-0.23 * g.radius} ${0.205 * g.radius}a${0.308 * g.radius} ${0.308 * g.radius} 0 0 1 0 ${-0.41 * g.radius}`}
                markerEnd={marker}
                stroke="var(--vox-action)"
              />
            </g>
          )}
        </g>
      ))}
      {annotations.map(({ g, x, y, rightSide, edge }) => {
        const a = Math.atan2(y - g.y, x - g.x);
        const endX = g.x + Math.cos(a) * g.radius * 0.8;
        const endY = g.y + Math.sin(a) * g.radius * 0.8;
        const speed = Number(Math.abs(g.turns).toFixed(3));
        return (
          <g key={g.name} fontSize={14 * scale}>
            <path
              d={`M${x} ${y}H${edge}L${endX} ${endY}`}
              strokeWidth={scale}
              stroke="var(--bp-line)"
              opacity=".68"
            />
            <circle
              cx={endX}
              cy={endY}
              r={2.4 * scale}
              fill="var(--vox-action)"
              stroke="none"
            />
            <g
              stroke="none"
              fill="currentColor"
              textAnchor={rightSide ? "end" : "start"}
              data-gear-label={g.name}
            >
              <text x={x} y={y - 9 * scale} fontWeight="600">
                {g.name}
              </text>
              <text x={x} y={y + 19 * scale} fontSize={12 * scale}>
                {g.teeth} teeth
              </text>
              <text
                x={x}
                y={y + 35 * scale}
                fontSize={10 * scale}
                opacity=".75"
              >
                {g.turns === 0
                  ? "Static"
                  : (g.turns > 0 ? "↻ " : "↺ ") +
                    speed +
                    (speed === 1 ? " turn" : " turns")}
              </text>
            </g>
          </g>
        );
      })}
      {scene.map((row, i) => {
        if (row[0] === "text" && labels)
          return primitive(
            ["text", labels.get(i) ?? row[1], row[2], row[3]],
            i,
          );
        const slot = collisions.get(i);
        if (row[0] === "text" && slot != null) {
          return primitive(
            [
              "text",
              (left + right) / 2,
              top - (slot + 0.55) * scale * 27,
              row[3],
            ],
            i,
          );
        }
        switch (row[0]) {
          case "rig":
            return <Rig key={i} row={row} t={t} />;
          case "section":
            return null;
          case "flow":
            return <Flow row={row} t={t} key={i} />;
          case "gear":
          case "mesh":
            return null;
          case "spin":
            return (
              <g
                key={i}
                transform={`rotate(${row[3] * t} ${row[1]} ${row[2]})`}
              >
                {row[4].map(primitive)}
              </g>
            );
          case "move":
            return (
              <g key={i} transform={`translate(${row[1] * t} ${row[2] * t})`}>
                {row[3].map(primitive)}
              </g>
            );
          default:
            return primitive(row, i);
        }
      })}
    </svg>
  );
}

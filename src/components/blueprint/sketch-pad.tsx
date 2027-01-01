import { useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import type { Step } from "@/features/blueprint/document";

type Ink = NonNullable<Step["sketch"]>;
function point(e: PointerEvent<SVGSVGElement>): [number, number] {
  const bounds = e.currentTarget.getBoundingClientRect();
  return [
    Math.round(
      Math.min(
        600,
        Math.max(0, ((e.clientX - bounds.left) * 600) / bounds.width),
      ),
    ),
    Math.round(
      Math.min(
        240,
        Math.max(0, ((e.clientY - bounds.top) * 240) / bounds.height),
      ),
    ),
  ];
}
export function SketchPad({
  ink,
  change,
}: {
  ink: Ink;
  change: (ink: Ink) => void;
}) {
  const [line, setLine] = useState<Ink[number]>([]);
  const pointer = useRef<number | null>(null);
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        Line drawing
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={!ink.length}
          onClick={() => change(ink.slice(0, -1))}
        >
          Undo stroke
        </Button>
      </div>
      <svg
        role="img"
        aria-label="Sketch with a mouse or pen"
        viewBox="0 0 600 240"
        className="bp-sketchpad"
        onPointerDown={(e) => {
          if (e.button !== 0 || ink.length >= 16 || pointer.current !== null)
            return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointer.current = e.pointerId;
          setLine([point(e)]);
        }}
        onPointerMove={(e) => {
          if (pointer.current !== e.pointerId) return;
          const next = point(e);
          setLine((prev) => [...prev, next]);
        }}
        onPointerUp={(e) => {
          if (pointer.current !== e.pointerId) return;
          const points = [...line, point(e)];
          change([
            ...ink,
            points.length <= 48
              ? points
              : Array.from(
                  { length: 48 },
                  (_, i) => points[Math.round((i * (points.length - 1)) / 47)],
                ),
          ]);
          pointer.current = null;
          setLine([]);
        }}
        onPointerCancel={() => {
          pointer.current = null;
          setLine([]);
        }}
      >
        {[...ink, line].map((stroke, i) => (
          <polyline
            key={i}
            points={stroke.map((p) => p.join(",")).join(" ")}
            stroke="currentColor"
            strokeWidth={2.5}
            fill="none"
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {ink.length === 16 && (
        <span className="text-xs">
          16 strokes used. Add a new line for another sketch.
        </span>
      )}
    </div>
  );
}

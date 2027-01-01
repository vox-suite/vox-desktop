import {
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from "react";
import { Eraser, PenLine, X, BrushCleaning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDrawing } from "@/features/blueprint/session";
import type { Step } from "@/features/blueprint/document";
import { Geometry } from "./vector-scene";
import { layout } from "@/features/blueprint/scene";
import "./whiteboard.css";

type Point = [number, number];

export function BoardTools({ tutor }: { tutor: boolean }) {
  const { drawing, document: store, selected, tool } = useDrawing();
  const row =
    drawing.steps.find((s) => s.id === selected) ?? drawing.steps.at(-1);
  function start() {
    if (!row) {
      const id = crypto.randomUUID();
      if (
        !store.apply(
          [
            { kind: "add", id, label: "Whiteboard" },
            { kind: "playback", line: 1 },
          ],
          id,
        )
      )
        return;
    } else if (row.id !== selected) store.select(row.id);
    store.setTool("pen");
  }
  if (tutor) return null;
  return (
    <div
      className="flex items-center gap-1"
      role="group"
      aria-label="Whiteboard tools"
    >
      <Button
        size="icon-sm"
        variant={tool === "pen" ? "secondary" : "ghost"}
        aria-label="Pen"
        title="Draw on whiteboard"
        aria-pressed={tool === "pen"}
        onClick={start}
      >
        <PenLine />
      </Button>
      {tool && (
        <>
          <Button
            size="icon-sm"
            variant={tool === "erase" ? "secondary" : "ghost"}
            aria-label="Erase annotation"
            title="Click one mark to erase"
            aria-pressed={tool === "erase"}
            onClick={() => store.setTool("erase")}
          >
            <Eraser />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Wipe ink"
            title="Wipe ink on this step"
            disabled={!row?.marks?.length}
            onClick={() => store.apply([{ kind: "wipe" }])}
          >
            <BrushCleaning />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Finish drawing"
            title="Finish drawing"
            onClick={() => store.setTool(null)}
          >
            <X />
          </Button>
        </>
      )}
    </div>
  );
}

export function Whiteboard({
  step,
  children,
  stage = false,
}: {
  step: Step;
  children?: ReactNode;
  stage?: boolean;
}) {
  const { document: store, tool, selected } = useDrawing();
  const mode = selected === step.id ? tool : null;
  const marker = "pen" + useId().replaceAll(":", "");
  const pending = useRef<{ id: number; token: string; points: Point[] } | null>(
    null,
  );
  const [line, preview] = useState("");
  const frame = useMemo(
    () =>
      step.scene
        ? layout(step.scene).viewBox
        : step.angle != null
          ? "0 0 620 360"
          : step.sketch?.length
            ? "0 0 600 240"
            : "0 0 600 320",
    [step.scene, step.angle, step.sketch],
  );
  function read(e: PointerEvent<SVGSVGElement>): Point {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    return [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10];
  }
  function reset() {
    pending.current = null;
    preview("");
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!mode || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    if (mode === "erase") {
      const part = (e.target as Element)
        .closest("[data-part-name]")
        ?.getAttribute("data-part-name");
      if (part) store.apply([{ kind: "erase", part }]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    pending.current = {
      id: e.pointerId,
      token: store.snapshot().token,
      points: [read(e)],
    };
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const drag = pending.current;
    if (!drag || drag.id !== e.pointerId) return;
    const p = read(e);
    // Retain both endpoints of long strokes with a fixed upper bound.
    if (drag.points.length === 256)
      drag.points = drag.points.filter((_, i) => i % 2 === 0);
    drag.points.push(p);
    preview(drag.points.join(" "));
  }
  function end(e: PointerEvent<SVGSVGElement>) {
    const drag = pending.current;
    if (!drag || drag.id !== e.pointerId) return;
    move(e);
    if (mode === "pen" && drag.token === store.snapshot().token) {
      const part = "stroke_" + crypto.randomUUID().slice(0, 8);
      store.apply([{ kind: "mark", part, shape: ["stroke", drag.points] }]);
    }
    reset();
  }
  return (
    <div className="bp-board" data-stage={stage}>
      {children}
      <svg
        className="bp-ink-layer"
        data-tool={mode ?? "off"}
        role="img"
        aria-label="Whiteboard ink"
        viewBox={frame}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onLostPointerCapture={reset}
        onPointerCancel={reset}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <defs>
          <marker
            id={marker}
            markerWidth="6"
            markerHeight="6"
            refX="5.5"
            refY="3"
            orient="auto-start-reverse"
          >
            <path d="M0 0L6 3L0 6Z" fill="currentColor" stroke="none" />
          </marker>
        </defs>
        {step.marks?.map(({ part, shape }) => (
          <g data-part-name={part} key={part + JSON.stringify(shape)}>
            <title>{part}</title>
            {shape[0] === "stroke" ? (
              <polyline points={shape[1].join(" ")} />
            ) : (
              <Geometry
                item={shape}
                marker={"url(#" + marker + ")"}
                scale={1}
              />
            )}
            {mode === "erase" && (
              <g opacity="0" strokeWidth="14" pointerEvents="all">
                {shape[0] === "stroke" ? (
                  <polyline points={shape[1].join(" ")} />
                ) : (
                  <Geometry item={shape} marker="none" scale={1} />
                )}
              </g>
            )}
          </g>
        ))}
        {line && <polyline points={line} />}
      </svg>
    </div>
  );
}

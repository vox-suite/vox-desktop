import {
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from "react";
import { Eraser, PenLine, BrushCleaning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDrawing } from "@/features/blueprint/session";
import type { Step } from "@/features/blueprint/document";
import { author } from "@/features/blueprint/board";
import { CheckMath } from "./pen-check";
import type { PenReview } from "@/features/blueprint/handwriting";
import { Geometry } from "./vector-scene";
import { layout } from "@/features/blueprint/scene";
import "./whiteboard.css";

type Point = [number, number];

export function BoardTools({ watch }: { watch?: PenReview }) {
  const { drawing, selected, document: store, tool } = useDrawing();
  const row =
    drawing.steps.find((s) => s.id === selected) ?? drawing.steps.at(-1);
  function select(mode: "pen" | "erase") {
    if (row && row.id !== selected) store.select(row.id);
    store.setTool(mode);
  }
  return (
    <div
      className="flex items-center gap-1"
      role="group"
      aria-label="Drawing tools"
    >
      {watch && <CheckMath watch={watch} />}
      <Button
        size="icon-sm"
        variant={tool === "pen" ? "secondary" : "ghost"}
        aria-label="Pen"
        title="Pen"
        aria-pressed={tool === "pen"}
        onClick={() => select("pen")}
      >
        <PenLine />
      </Button>
      <Button
        size="icon-sm"
        variant={tool === "erase" ? "secondary" : "ghost"}
        disabled={!row?.marks?.length}
        aria-label="Erase annotation"
        title="Erase a stroke"
        aria-pressed={tool === "erase"}
        onClick={() => select("erase")}
      >
        <Eraser />
      </Button>
      {!!row?.marks?.length && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Wipe ink"
          title="Clear all ink"
          onClick={() => {
            store.pen({ kind: "wipe" });
            store.setTool("pen");
          }}
        >
          <BrushCleaning />
        </Button>
      )}
    </div>
  );
}

export function Whiteboard({
  step,
  children,
  stage = false,
  blank = false,
}: {
  step: Step;
  children?: ReactNode;
  stage?: boolean;
  blank?: boolean;
}) {
  const { document: store, tool, selected } = useDrawing();
  const mode = blank ? "pen" : selected === step.id ? tool : null;
  const marker = "pen" + useId().replaceAll(":", "");
  const pending = useRef<{ id: number; base: Step; points: Point[] } | null>(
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
    if (pending.current) store.setWriting(false);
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
      if (part) {
        store.pen({ kind: "erase", part });
        if (step.marks?.length === 1) store.setTool("pen");
      }
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    store.setWriting(true);
    pending.current = {
      id: e.pointerId,
      base: step,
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
    // Accept a concurrent annotation while the pointer is down. Never
    // transplant a stroke to another step or coordinate system.
    const base = drag.base;
    if (blank && !store.snapshot().drawing.steps.length) {
      const id = crypto.randomUUID();
      if (store.apply([{ kind: "add", id, label: "Whiteboard" }], id)) {
        store.setTool("pen");
        store.pen({
          kind: "mark",
          part: "stroke_" + crypto.randomUUID().slice(0, 8),
          shape: ["stroke", drag.points],
        });
      }
      reset();
      return;
    }
    if (
      mode === "pen" &&
      store.snapshot().selected === base.id &&
      step.id === base.id &&
      step.scene === base.scene &&
      step.angle === base.angle &&
      step.sketch === base.sketch &&
      step.math === base.math
    ) {
      const part = "stroke_" + crypto.randomUUID().slice(0, 8);
      store.pen({ kind: "mark", part, shape: ["stroke", drag.points] });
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
          <g
            data-author={author({ part, shape })}
            data-part-name={part}
            key={part + JSON.stringify(shape)}
          >
            <title>
              {shape[0] === "stroke" ? "Your stroke" : "Vox · " + part}
            </title>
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

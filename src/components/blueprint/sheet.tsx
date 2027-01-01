import { Whiteboard } from "./whiteboard";
import { VectorScene } from "./vector-scene";
import { memo, useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { typeset, type Step } from "@/features/blueprint/document";
import { useDrawing } from "@/features/blueprint/session";
import { SpokenNote, InkEquation, type Ink } from "./ink";
import { EngineSection } from "./engine";

export const Writing = memo(function Writing({
  step,
  ink,
  boardActive = false,
}: {
  step: Step;
  boardActive?: boolean;
  ink?: Ink;
}) {
  return (
    <>
      <h2>{step.label}</h2>
      {step.scene ||
      step.angle != null ||
      !!step.sketch?.length ||
      boardActive ||
      step.marks?.length ? (
        <Whiteboard step={step}>
          {step.scene && (
            <VectorScene
              scene={step.scene}
              label={step.label}
              progress={
                ink ? ink.elapsed / (ink.duration || step.ms || 9000) : 1
              }
              reduced={matchMedia("(prefers-reduced-motion: reduce)").matches}
            />
          )}
          {step.angle != null && <EngineSection angle={step.angle} />}
          {step.sketch?.length ? (
            <svg
              role="img"
              aria-label={step.label}
              className="bp-engine"
              viewBox="0 0 600 240"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            >
              {step.sketch.map((line, i) => (
                <polyline
                  key={i}
                  points={line.map((p) => p.join(",")).join(" ")}
                />
              ))}
            </svg>
          ) : null}
        </Whiteboard>
      ) : null}
      {step.math && ink ? (
        <InkEquation ink={ink} math={step.math} />
      ) : (
        step.math && (
          <div
            className="bp-expression"
            dangerouslySetInnerHTML={{ __html: typeset(step.math) }}
          />
        )
      )}
      {step.note && <SpokenNote note={step.note} ink={ink} />}
    </>
  );
});
export function Sheet({
  edit,
  ink,
}: {
  ink?: Ink;
  edit: (step: Step) => void;
}) {
  const { drawing, selected, tool, document: store, scrollTo } = useDrawing();
  const { steps } = drawing;
  const wrap = useRef<HTMLDivElement>(null);
  const [line, go] = useState("");
  // Read virtual rows here each render. Never pass the mutable virtualizer to memoized children.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count: steps.length,
    getScrollElement: () => wrap.current,
    getItemKey: (i) => steps[i].id,
    estimateSize: (i) =>
      steps[i].scene || steps[i].angle != null
        ? 520
        : steps[i].math
          ? 185
          : 112,
    overscan: 3,
  });
  useEffect(() => {
    const saved = store.view.scroll;
    const target = saved?.request === scrollTo ? saved : scrollTo;
    if (target)
      virtual.scrollToIndex(Math.min(target.index, virtual.options.count - 1), {
        align: "start",
      });
  }, [scrollTo, virtual, store]);
  const target = steps.find((s) => s.id === selected);
  return (
    <div className="bp-writing absolute inset-0 flex flex-col">
      <div className="bp-sheet-tools">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (store.focus(Number(line) - 1)) go("");
          }}
        >
          <label className="flex items-center gap-2">
            Line
            <Input
              aria-label="Go to line"
              type="number"
              min="1"
              max={steps.length}
              required
              value={line}
              onChange={(e) => go(e.target.value)}
              className="h-7 w-20 text-foreground"
            />
          </label>
          <span>of {steps.length.toLocaleString()}</span>
          <Button
            type="submit"
            size="xs"
            variant="outline"
            className="text-foreground"
          >
            Go
          </Button>
        </form>
        {target && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="text-foreground"
              size="sm"
              onClick={() => edit(target)}
            >
              <Pencil />
              Edit line
            </Button>
            <Button
              variant="outline"
              className="text-foreground"
              size="icon-sm"
              aria-label="Remove line"
              onClick={() => store.apply([{ kind: "remove", id: target.id }])}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      <div
        ref={wrap}
        onScroll={(e) => {
          const row = virtual.getVirtualItemForOffset(
            e.currentTarget.scrollTop,
          );
          if (row)
            store.remember({ scroll: { index: row.index, request: scrollTo } });
        }}
        className="min-h-0 flex-1 overflow-auto"
        aria-label="Engineering sheet"
        role="region"
      >
        <div className="bp-roll" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((item) => {
            const s = steps[item.index];
            return (
              <article
                key={s.id}
                ref={virtual.measureElement}
                className="bp-line"
                data-index={item.index}
                aria-current={selected === s.id}
                style={{ transform: "translateY(" + item.start + "px)" }}
                onClick={() => store.select(s.id)}
                onDoubleClick={() => edit(s)}
              >
                <button
                  className="bp-number"
                  aria-label={"Select line " + (item.index + 1)}
                  aria-pressed={selected === s.id}
                  onClick={() => store.select(s.id)}
                >
                  {String(item.index + 1).padStart(3, "0")}
                </button>
                <div className="min-w-0">
                  <Writing
                    boardActive={!!tool && s.id === selected}
                    step={s}
                    ink={ink?.id === s.id ? ink : undefined}
                  />
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}

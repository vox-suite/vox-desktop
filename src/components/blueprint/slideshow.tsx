import { Whiteboard } from "./whiteboard";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { StepRail } from "./step-rail";
import { useDrawing } from "@/features/blueprint/session";
import { arrange, locate } from "@/features/blueprint/scroll";
import { EngineSection } from "./engine";
import { VectorScene } from "./vector-scene";
import { Sketch } from "./sheet";
import { layout } from "@/features/blueprint/scene";
import { typeset } from "@/features/blueprint/document";

export function ScrollDrawing() {
  const { drawing, document: store, presentation } = useDrawing();
  const segments = useMemo(() => arrange(drawing.steps), [drawing.steps]);
  const total = segments[segments.length - 1].end;
  const area = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState(0);
  const [reduced, setReduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useLayoutEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    function update() {
      setReduced(media.matches);
    }
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useLayoutEffect(() => {
    const saved = store.view.slide;
    const selected = store.snapshot().selected;
    const index =
      presentation?.line != null
        ? presentation.line - 1
        : segments.findIndex((s) => s.step.id === selected);
    const start =
      saved && saved.command === presentation
        ? saved.offset
        : (segments[index]?.start ?? 0);
    const pane = area.current!;
    pane.scrollTop = Math.max(0, Math.min(start, total));
    setOffset(pane.scrollTop);
    store.remember({
      slide: { command: presentation, offset: pane.scrollTop },
    });
    // Select the restored line before any scroll events. Selecting the first
    // line here would discard a saved voice position on a later line.
    store.select(segments[locate(segments, pane.scrollTop)].step.id);
  }, [presentation, segments, store, total]);
  const index = locate(segments, offset);
  const { step, start, end, from, to, motion, caption } = segments[index];
  const formula = useMemo(
    () => (step.math ? typeset(step.math) : null),
    [step.math],
  );
  const hasArt = !!(step.scene || step.angle != null || step.sketch?.length);
  const aspect = useMemo(() => {
    if (!step.scene) return step.sketch?.length ? 2.5 : 620 / 360;
    const [, , w, h] = layout(step.scene).viewBox.split(" ").map(Number);
    return Math.max(1, w / h);
  }, [step.scene, step.sketch]);
  const art = useRef<HTMLDivElement>(null);
  const section =
    step.scene?.[0]?.[0] === "section"
      ? step.scene[0][2]
      : step.angle != null
        ? "engine"
        : null;
  const overview = section === "all" && step.scene?.[0]?.[1] === "cooling";
  // Narrow panes can pan the cutaway and ink together. Bring the part
  // Vox is describing into view on entry, without fighting manual panning.
  useLayoutEffect(() => {
    const el = art.current!;
    if (!section) {
      el.scrollLeft = 0;
      return;
    }
    const fraction =
      section === "condenser" ? 1 : section === "evaporator" ? 0 : 0.5;
    const frame = () => {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) * fraction;
    };
    frame();
    const observer = new ResizeObserver(frame);
    observer.observe(el);
    return () => observer.disconnect();
  }, [section, step.id]);
  const distance = Math.max(0, offset - start);
  const progress = Math.min(1, distance / motion);
  const angle = reduced
    ? step.angle
    : Math.min(719.99, from + (to - from) * progress);

  return (
    <section
      className="bp-show"
      aria-label="Scroll drawing"
      tabIndex={0}
      ref={area}
      data-offset={offset}
      onScroll={(event) => {
        const y = Math.max(0, Math.min(total, event.currentTarget.scrollTop));
        setOffset(y);
        store.select(segments[locate(segments, y)].step.id);
        store.remember({ slide: { command: presentation, offset: y } });
      }}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.target !== e.currentTarget)
          return;
        const next = segments[index + 1]?.start ?? total;
        const back = distance > 1 ? start : (segments[index - 1]?.start ?? 0);
        const target =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? total
              : e.key === "PageDown" || e.key === "ArrowRight"
                ? next
                : e.key === "PageUp" || e.key === "ArrowLeft"
                  ? back
                  : undefined;
        if (target != null) {
          e.preventDefault();
          e.currentTarget.scrollTop = target;
        }
      }}
    >
      <div className="bp-stage" data-art={hasArt}>
        <div className="bp-stage-title" aria-live="polite">
          {segments.length > 1 && (
            <span>
              {String(index + 1).padStart(2, "0")} / {segments.length}
            </span>
          )}
          <h2 title={step.label}>{step.label}</h2>
        </div>
        <div
          className="bp-stage-art"
          ref={art}
          data-cutaway={!!section && !overview}
          style={
            hasArt
              ? {
                  height: `clamp(${section && !overview ? 330 : 0}px, ${90 / aspect}cqw, ${Math.min(540, 920 / aspect)}px)`,
                }
              : undefined
          }
        >
          <Whiteboard step={step} stage>
            {step.scene ? (
              <VectorScene
                scene={step.scene}
                label={step.label}
                progress={progress}
                reduced={reduced}
              />
            ) : step.angle != null ? (
              <EngineSection angle={angle ?? step.angle} />
            ) : step.sketch?.length ? (
              <Sketch step={step} />
            ) : null}
          </Whiteboard>
        </div>
        {formula && (
          <div
            className="bp-expression"
            dangerouslySetInnerHTML={{ __html: formula }}
          />
        )}
        {step.note && (
          <p
            className="bp-caption"
            style={{
              visibility:
                caption > 0 && (distance < caption || caption === end - start)
                  ? "visible"
                  : "hidden",
            }}
          >
            {step.note}
          </p>
        )}
        <StepRail
          area={area}
          segments={segments}
          index={index}
          fraction={
            segments.length === 1 ? Math.round((24 * offset) / total) / 24 : 0
          }
        />
      </div>
      <div aria-hidden style={{ height: total }} />
    </section>
  );
}

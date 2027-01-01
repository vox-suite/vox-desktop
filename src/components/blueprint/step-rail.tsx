import { memo, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { arrange } from "@/features/blueprint/scroll";

// Keep the same small footprint for a short walkthrough and a 2,048-line
// sheet. The current mark always represents the actual selected step.
export const StepRail = memo(function StepRail({
  area,
  segments,
  index,
  fraction,
}: {
  area: RefObject<HTMLElement | null>;
  segments: ReturnType<typeof arrange>;
  index: number;
  fraction: number;
}) {
  const [hover, point] = useState<number | null>(null);
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const rail = useRef<HTMLElement>(null);
  const last = segments.length - 1;
  const count = last === 0 ? 25 : Math.min(25, segments.length);
  const active =
    last === 0
      ? Math.round(fraction * (count - 1))
      : index === 0 || index === last
        ? index === 0
          ? 0
          : count - 1
        : Math.min(
            count - 2,
            Math.max(1, Math.round((index * (count - 1)) / last)),
          );
  // Follow the selected mark after React commits the new scroll position.
  useLayoutEffect(() => {
    const nav = rail.current;
    if (nav?.contains(document.activeElement))
      nav
        .querySelector<HTMLButtonElement>('[aria-current="step"]')
        ?.focus({ preventScroll: true });
  }, [active]);
  const stepAt = (i: number) =>
    i === active ? index : Math.round((last * i) / (count - 1));
  function jump(i: number) {
    const pane = area.current;
    if (!pane) return;
    pane.scrollTop =
      last === 0
        ? Math.round((segments[0].end * i) / (count - 1))
        : segments[stepAt(i)].start;
  }
  return (
    <nav
      className="bp-step-rail"
      ref={rail}
      aria-label="Drawing steps"
      style={{ height: Math.min(260, count * 16) }}
      onPointerLeave={() => point(null)}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        drag.current = { start: event.clientY, moved: false };
        (event.target as HTMLElement).setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const y = Math.max(
          0,
          Math.min(1, (event.clientY - box.top) / box.height),
        );
        const i = Math.min(count - 1, Math.floor(y * count));
        point(i);
        if (!drag.current || !event.buttons) return;
        if (Math.abs(event.clientY - drag.current.start) > 3)
          drag.current.moved = true;
        if (drag.current.moved) jump(i);
      }}
      onPointerCancel={() => {
        drag.current = null;
        point(null);
      }}
      onPointerUp={(event) => {
        if (event.pointerType === "touch") point(null);
        if (!drag.current?.moved) drag.current = null;
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const dir =
          event.key === "ArrowDown" || event.key === "ArrowRight"
            ? 1
            : event.key === "ArrowUp" || event.key === "ArrowLeft"
              ? -1
              : 0;
        if (!dir && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        const pane = area.current;
        if (!pane) return;
        if (event.key === "Home") pane.scrollTop = 0;
        else if (event.key === "End") pane.scrollTop = segments[last].end;
        else if (last === 0)
          jump(Math.min(count - 1, Math.max(0, active + dir)));
        else
          pane.scrollTop =
            segments[Math.min(last, Math.max(0, index + dir))].start;
        point(null);
      }}
    >
      {Array.from({ length: count }, (_, i) => {
        const target = stepAt(i);
        const label = segments[target].step.label;
        const number =
          last === 0
            ? Math.round((100 * i) / (count - 1)) + "%"
            : String(target + 1).padStart(2, "0");
        const proximity = hover == null ? 10 : Math.abs(hover - i);
        return (
          <button
            key={i}
            type="button"
            tabIndex={active === i ? 0 : -1}
            aria-label={
              last === 0
                ? label + " " + number
                : "Step " + (target + 1) + ", " + label
            }
            aria-current={active === i ? "step" : undefined}
            data-near={Math.min(proximity, 3)}
            data-past={i < active}
            onPointerEnter={() => point(i)}
            onClick={(event) => {
              if (!event.detail || !drag.current?.moved) jump(i);
              drag.current = null;
            }}
          >
            <span className="bp-step-preview" aria-hidden>
              <b>{number}</b>
              <span>{label}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
});

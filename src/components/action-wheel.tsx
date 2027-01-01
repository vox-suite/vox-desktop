import { useCallback, useEffect, useRef, useState } from "react";
import { ActionGlyph } from "./action-glyph";

import { modes, types } from "./action-modes";
const wrap = (v: number) => ((v % types.length) + types.length) % types.length;
const degrees = 180 / types.length;
const rad = Math.PI / 180;

// Keep the wheel's angle unbounded. Crossing the seam between the last and
// first sector should always move through a single detent.
export function ActionWheel({
  onChange,
}: {
  onChange: (index: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [position, setPosition] = useState(0);
  const cursor = useRef(0);
  const start = useRef<{ angle: number; position: number } | null>(null);
  const [dragging, drag] = useState(false);
  const moved = useRef(false);
  const active = Math.round(position);
  const seek = useCallback(
    (v: number) => {
      cursor.current = v;
      setPosition(v);
      onChange(wrap(Math.round(v)));
    },
    [onChange],
  );
  useEffect(() => {
    const node = host.current!;
    const resize = new ResizeObserver(([entry]) =>
      setWidth(Math.max(300, entry.contentRect.width)),
    );
    resize.observe(node);
    let timer: number | undefined;
    let last = 0;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey) return;
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      const delta = e.deltaMode
        ? Math.sign(d)
        : Math.max(-1, Math.min(1, d / 105));
      if (performance.now() - last > 140)
        cursor.current = Math.round(cursor.current);
      last = performance.now();
      seek(cursor.current + delta);
      clearTimeout(timer);
      timer = window.setTimeout(() => seek(Math.round(cursor.current)), 120);
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      clearTimeout(timer);
      node.removeEventListener("wheel", wheel);
    };
  }, [seek]);
  const compact = width < 510;
  const r = Math.min(304, width / 2 - 12);
  const inner = r - (compact ? 86 : 118);
  const cy = r + 22;
  const half = degrees / 2;
  function angle(x: number, y: number) {
    const b = host.current!.getBoundingClientRect();
    return (
      Math.atan2(
        x - b.left - b.width / 2,
        (cy * b.width) / width - (y - b.top),
      ) / rad
    );
  }
  function release() {
    if (!start.current) return;
    start.current = null;
    drag(false);
    seek(Math.round(cursor.current));
  }
  function point(radius: number, side: number) {
    return [
      side * radius * Math.sin(half * rad),
      -radius * Math.cos(half * rad),
    ].join(" ");
  }
  function arc(radius: number) {
    return (
      "M" +
      point(radius, -1) +
      " A" +
      radius +
      " " +
      radius +
      " 0 0 1 " +
      point(radius, 1)
    );
  }
  const sector =
    arc(r) +
    " L" +
    point(inner, 1) +
    " A" +
    inner +
    " " +
    inner +
    " 0 0 0 " +
    point(inner, -1) +
    " Z";
  return (
    <div
      className="action-wheel"
      role="group"
      aria-label="Recording type"
      ref={host}
      onPointerDown={(e) => {
        moved.current = false;
        start.current = {
          position: cursor.current,
          angle: angle(e.clientX, e.clientY),
        };
      }}
      onPointerMove={(e) => {
        if (!start.current || !e.buttons) return;
        const delta =
          (start.current.angle - angle(e.clientX, e.clientY)) / degrees;
        if (!moved.current && Math.abs(delta) < 0.045) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        moved.current = true;
        drag(true);
        seek(start.current.position + delta);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          seek(active + (e.key === "ArrowLeft" ? -1 : 1));
          requestAnimationFrame(() =>
            host.current
              ?.querySelector<SVGGElement>("[aria-pressed=true]")
              ?.focus(),
          );
        }
      }}
    >
      <svg
        viewBox={[-width / 2, 0, width, cy].join(" ")}
        width="100%"
        style={{ display: "block" }}
      >
        <path d="M-6 5 H6 L0 14 Z" fill="var(--vox-action)" />
        <g transform={"translate(0 " + cy + ")"}>
          {Array.from({ length: 7 }, (_, i) => active + i - 3).map((slot) => {
            // One extra wedge beyond each edge slides into view during rotation.
            const outside = Math.abs(slot - active) > 2;
            const key = types[wrap(slot)],
              selected = slot === active,
              [label, , tone] = modes[key];

            const center = compact ? 61 : 82;
            return (
              <g
                key={slot}
                className="action-sector"
                role={outside ? undefined : "button"}
                aria-hidden={outside || undefined}
                aria-label={label}
                aria-pressed={selected}
                tabIndex={selected ? 0 : -1}
                style={{
                  color: selected
                    ? "var(--vox-action)"
                    : "var(--vox-" + tone + ")",
                  transform: "rotate(" + (slot - position) * degrees + "deg)",
                  transition: dragging ? "none" : undefined,
                }}
                onClick={(e) => {
                  if (!moved.current || e.detail === 0) seek(slot);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    seek(slot);
                  }
                }}
              >
                <path
                  className="sector-face"
                  d={sector}
                  stroke="var(--border)"
                  fill="currentColor"
                  fillOpacity={selected ? 0.12 : 0.027}
                />
                <path
                  d={arc(r)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={selected ? 3 : 1.25}
                  opacity={selected ? 1 : 0.65}
                />
                {Array.from({ length: 25 }, (_, i) => (
                  <path
                    key={i}
                    transform={"rotate(" + (i - 12) * (degrees / 25) + ")"}
                    d={"M0 " + (4 - r) + " v" + (i % 4 === 0 ? 8 : 4)}
                    stroke="currentColor"
                    opacity=".64"
                  />
                ))}
                <text
                  textAnchor="middle"
                  y={(compact ? 33 : 45) - r}
                  fontSize={compact ? 9 : 12}
                  fontWeight={selected ? 700 : 550}
                  letterSpacing="1"
                  fill="var(--vox-text)"
                >
                  {label.toUpperCase()}
                </text>
                <g transform={"translate(-13 " + (center - r - 13) + ")"}>
                  <ActionGlyph name={key} size={26} />
                </g>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="action-wheel-tip" aria-live="polite">
        <strong>{modes[types[wrap(active)]][0]}</strong>
        <p>{modes[types[wrap(active)]][1]}</p>
      </div>
    </div>
  );
}

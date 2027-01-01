import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  SkipBack,
  SkipForward,
  Layers2,
  Captions,
  Play,
  Pause,
  RotateCcw,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Step } from "@/features/blueprint/document";
import { useDrawing } from "@/features/blueprint/session";
import { EngineSection } from "./engine";
import { Writing } from "./sheet";

function arrange(steps: Step[]) {
  let end = 0;
  return steps.map((step, i) => {
    const start = end;
    const ms = step.ms ?? (step.angle == null ? 3500 : 2000);
    const text = step.note
      ? (step.text_ms ??
        Math.max(
          ms,
          Math.min(10000, Math.ceil(step.note.split(/\s+/).length / 3) * 1000),
        ))
      : 0;
    end += Math.max(ms, text);
    const angle = step.angle;
    const before = steps[i - 1]?.angle,
      after = steps[i + 1]?.angle;
    const from =
      angle == null
        ? 0
        : before != null && before < angle
          ? (before + angle) / 2
          : 0;
    const to =
      angle == null
        ? 0
        : after != null && after > angle
          ? (angle + after) / 2
          : 720;
    return { step, start, ms, text, end, from, to };
  });
}
type Clip = ReturnType<typeof arrange>[number];
function at(clips: Clip[], time: number) {
  let lo = 0,
    hi = clips.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (time < clips[mid].end) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
const clock = (ms: number) =>
  Math.floor(ms / 60000) +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0");
const percent = (n: number, total: number) => (100 * n) / total + "%";

// The ruler scales to the timeline, independently of Vox's rendering cadence.
const Ruler = memo(function Ruler({ total }: { total: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const target = total / Math.max(1, Math.floor(width / 78));
  const scale = 10 ** Math.floor(Math.log10(target));
  const tick =
    [
      100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000,
      300000, 600000, 900000, 1800000, 3600000,
    ].find((n) => n >= target) ?? Math.ceil(target / scale) * scale;
  const minor = tick / 5;
  return (
    <div ref={ref} className="bp-ruler">
      {Array.from({ length: Math.ceil(total / minor) }, (_, i) => {
        const t = i * minor;
        return (
          <i key={i} style={{ left: percent(t, total) }}>
            {i % 5 === 0 && (1 - t / total) * width > 48 && (
              <span>
                {tick < 1000 ? (t / 1000).toFixed(2) + "s" : clock(t)}
              </span>
            )}
          </i>
        );
      })}
    </div>
  );
});

// One seek surface keeps thousands of steps out of the tab order.
const Tracks = memo(function Tracks({
  clips,
  total,
  index,
  caption,
}: {
  clips: Clip[];
  total: number;
  index: number;
  caption: boolean;
}) {
  const group = Math.ceil(clips.length / 48);
  return (
    <>
      {(["ms", "text"] as const).map((k) =>
        k === "text" && !caption ? null : (
          <div key={k} className={"bp-track bp-track-" + k}>
            {Array.from(
              { length: Math.ceil(clips.length / group) },
              (_, bucket) => {
                const i = bucket * group;
                const c = clips[i];
                const last = Math.min(clips.length - 1, i + group - 1);
                const duration = clips[last].end - c.start;
                const len = group === 1 ? c[k] : duration;
                if (!len) return null;
                return (
                  <div
                    key={c.step.id}
                    className="bp-clip"
                    data-active={i <= index && index <= last}
                    style={{
                      left: percent(c.start, total),
                      width: percent(k === "ms" ? duration : len, total),
                    }}
                  >
                    <span style={{ width: percent(len, duration) }} />
                    {k === "ms" && (
                      <b>
                        {group === 1
                          ? c.step.label.split(" · ").at(-1)
                          : i + 1 + "–" + (last + 1)}
                      </b>
                    )}
                  </div>
                );
              },
            )}
          </div>
        ),
      )}
    </>
  );
});
export function Slideshow({ edit }: { edit: (s: Step) => void }) {
  const { drawing, document: store, presentation, selected } = useDrawing();
  const clips = useMemo(() => arrange(drawing.steps), [drawing.steps]);
  const total = clips[clips.length - 1].end;
  const fps = drawing.fps ?? 12;
  const saved = store.view.slide;
  const [time, setTime] = useState(() =>
    saved && saved.command === presentation
      ? saved.time
      : (clips[
          Math.max(
            0,
            drawing.steps.findIndex((s) => s.id === selected),
          )
        ]?.start ?? 0),
  );
  const [running, run] = useState(false);
  const [command, seen] = useState<typeof presentation>(saved?.command ?? null);
  const [rate, speed] = useState(saved?.rate ?? 1);
  const [reduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const current = Math.min(total, time);
  const index = at(clips, current),
    clip = clips[index],
    step = clip.step;
  const elapsed = current - clip.start;
  const pos = useRef(current);
  if (command !== presentation) {
    seen(presentation);
    if (presentation?.line != null)
      setTime(clips[presentation.line - 1]?.start ?? 0);
    run(presentation?.play ?? false);
  }
  useEffect(() => {
    pos.current = current;
    store.remember({ slide: { command: presentation, time: current, rate } });
  }, [current, presentation, rate, store]);
  useEffect(() => {
    if (!running) return;
    const start = performance.now(),
      base = pos.current;
    const timer = setInterval(() => {
      const next = Math.min(total, base + (performance.now() - start) * rate);
      setTime(next);
      if (next >= total) run(false);
    }, 1000 / fps);
    return () => clearInterval(timer);
  }, [running, fps, rate, total, command]);
  const seek = useMemo(
    () => (i: number) => {
      const target = clips[i];
      if (!target) return;
      run(false);
      setTime(target.start);
      store.select(target.step.id);
    },
    [clips, store],
  );
  const angle = reduced
    ? step.angle
    : Math.max(
        0,
        Math.min(
          719.99,
          clip.from +
            (clip.to - clip.from) * Math.min(1, elapsed / clip.ms) -
            0.001,
        ),
      );
  const caption = useMemo(() => clips.some((c) => c.text > 0), [clips]);
  // Update the voice context once on pause or completion, never on a frame tick.
  useEffect(() => {
    if (!running) store.select(step.id);
  }, [running, step.id, store]);
  return (
    <section className="bp-show" aria-label="Blueprint slideshow">
      <div className="bp-stage">
        <div className="bp-stage-title">
          <span>
            {String(index + 1).padStart(2, "0")} / {clips.length}
          </span>
          <h2>{step.label}</h2>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Edit slide"
            onClick={() => {
              seek(index);
              edit(step);
            }}
          >
            <Pencil />
          </Button>
        </div>
        <div className="bp-stage-art">
          {step.angle != null ? (
            <EngineSection angle={angle ?? step.angle} />
          ) : (
            <Writing
              step={{
                ...step,
                note: undefined,
                label: step.math || step.sketch?.length ? "" : step.label,
              }}
            />
          )}
        </div>
        <p
          className="bp-caption"
          style={{
            visibility:
              elapsed < clip.text || clip.text === clip.end - clip.start
                ? "visible"
                : "hidden",
          }}
        >
          {step.note}
        </p>
      </div>
      <div className="bp-timeline">
        <div className="bp-controls">
          <div className="bp-time">
            <strong>{clock(current)}</strong>
            <span> / {clock(total)}</span>
          </div>
          <div className="bp-transport">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Previous slide"
              disabled={index === 0}
              onClick={() => seek(index - 1)}
            >
              <SkipBack />
            </Button>
            <Button
              size="icon-sm"
              aria-label={running ? "Pause slideshow" : "Play slideshow"}
              onClick={() => {
                if (current >= total) setTime(0);
                run(!running);
              }}
            >
              {running ? (
                <Pause />
              ) : current >= total ? (
                <RotateCcw />
              ) : (
                <Play />
              )}
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Next slide"
              disabled={index + 1 >= clips.length}
              onClick={() => seek(index + 1)}
            >
              <SkipForward />
            </Button>
          </div>
          <div role="group" aria-label="Playback speed" className="bp-speed">
            {[1, 2, 3].map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={rate === value}
                onClick={() => speed(value)}
              >
                {value}×
              </button>
            ))}
          </div>
        </div>
        <div className="bp-trackgrid">
          <div className="bp-layers" aria-hidden>
            <Layers2 size={14} />
            {caption && <Captions size={14} />}
          </div>
          <div className="bp-rails">
            <div className="bp-lanes" aria-hidden>
              <Ruler total={total} />
              <Tracks
                clips={clips}
                index={index}
                total={total}
                caption={caption}
              />
              <div
                className="bp-cursor"
                style={{ left: percent(current, total) }}
              />
            </div>
            <input
              type="range"
              aria-label="Seek slideshow"
              aria-valuetext={clock(current) + " · " + step.label}
              min={0}
              max={total}
              step={1}
              value={Math.round(current)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  seek(
                    Math.max(
                      0,
                      Math.min(
                        clips.length - 1,
                        index + (e.key === "ArrowLeft" ? -1 : 1),
                      ),
                    ),
                  );
                }
              }}
              onChange={(e) => {
                const t = e.target.valueAsNumber;
                run(false);
                setTime(t);
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

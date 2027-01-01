import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  RotateCcw,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
const clock = (n: number) =>
  Math.floor(n / 60000) +
  ":" +
  String(Math.floor(n / 1000) % 60).padStart(2, "0") +
  "." +
  Math.floor((n % 1000) / 100);
const percent = (n: number, total: number) => (100 * n) / total + "%";

// Paint bounded groups on very long sheets. The scrubber still reaches every step.
const Tracks = memo(function Tracks({
  clips,
  total,
  index,
  seek,
}: {
  clips: Clip[];
  total: number;
  index: number;
  seek: (n: number) => void;
}) {
  const group = Math.ceil(clips.length / 48);
  return (
    <>
      {(["ms", "text"] as const).map((k) => (
        <div key={k} className={"bp-track bp-track-" + k}>
          {clips.map((c, i) => {
            if (i % group !== 0) return null;
            const last = Math.min(clips.length - 1, i + group - 1);
            const len = group === 1 ? c[k] : clips[last].end - c.start;
            if (!len) return null;
            const active = i <= index && index <= last;
            const label = group === 1 ? c.step.label : i + 1 + "–" + (last + 1);
            return (
              <button
                type="button"
                title={label}
                key={c.step.id}
                aria-label={(k === "ms" ? "Drawing " : "Caption ") + (i + 1)}
                aria-current={active}
                style={{
                  left: percent(c.start, total),
                  width: percent(len, total),
                }}
                onClick={() => seek(i)}
              >
                <span>{group === 1 ? i + 1 : label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </>
  );
});
function Timing({
  name,
  value,
  min,
  change,
}: {
  name: string;
  value: number;
  min: number;
  change: (ms: number) => void;
}) {
  return (
    <label>
      {name}
      <Input
        key={value}
        aria-label={name + " seconds"}
        type="number"
        step={0.25}
        min={min}
        max={60}
        defaultValue={value / 1000}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const n = e.target.valueAsNumber;
          if (!Number.isFinite(n) || n < min || n > 60)
            e.target.value = String(value / 1000);
          else if (n !== value / 1000) change(Math.round(n * 1000));
        }}
      />
      s
    </label>
  );
}
export function Slideshow({ edit }: { edit: (s: Step) => void }) {
  const { drawing, document: store, presentation, selected } = useDrawing();
  const clips = useMemo(() => arrange(drawing.steps), [drawing.steps]);
  const total = clips[clips.length - 1].end;
  const fps = drawing.fps ?? 12;
  const [time, setTime] = useState(
    () =>
      clips[
        Math.max(
          0,
          drawing.steps.findIndex((s) => s.id === selected),
        )
      ]?.start ?? 0,
  );
  const [running, run] = useState(false);
  const [command, seen] = useState<typeof presentation>(null);
  const [rate, speed] = useState(1);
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
  }, [current]);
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
  const setDuration = (key: "ms" | "text_ms", ms: number) =>
    store.apply([{ kind: "playback", line: index + 1, [key]: ms }]);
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
          <div className="flex items-center">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Previous slide"
              disabled={index === 0}
              onClick={() => seek(index - 1)}
            >
              <ChevronLeft />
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
              <ChevronRight />
            </Button>
          </div>
          <output>
            {clock(current)} / {clock(total)}
          </output>
          <select
            aria-label="Playback speed"
            value={rate}
            onChange={(e) => speed(Number(e.target.value))}
          >
            {[0.5, 1, 1.5, 2].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
          <select
            aria-label="Frame rate"
            value={fps}
            onChange={(e) =>
              store.apply([{ kind: "playback", fps: Number(e.target.value) }])
            }
          >
            {[...new Set([1, 6, 12, 15, 24, 30, fps])]
              .sort((a, b) => a - b)
              .map((v) => (
                <option key={v} value={v}>
                  {v} fps
                </option>
              ))}
          </select>
          <div className="ml-auto flex items-center gap-3" key={step.id}>
            <Timing
              name="Drawing"
              value={clip.ms}
              min={0.25}
              change={(ms) => setDuration("ms", ms)}
            />
            {step.note && (
              <Timing
                name="Caption"
                value={clip.text}
                min={0}
                change={(ms) => setDuration("text_ms", ms)}
              />
            )}
          </div>
        </div>
        <div className="bp-trackgrid">
          <aside>
            <span>Drawing</span>
            <span>Caption</span>
          </aside>
          <div className="bp-rails">
            <input
              type="range"
              aria-label="Seek slideshow"
              aria-valuetext={clock(current)}
              min={0}
              max={total}
              step={1}
              value={Math.round(current)}
              onChange={(e) => {
                const t = e.target.valueAsNumber;
                run(false);
                setTime(t);
                store.select(clips[at(clips, t)].step.id);
              }}
            />
            <Tracks clips={clips} index={index} total={total} seek={seek} />
            <div
              className="bp-cursor"
              style={{ left: percent(current, total) }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

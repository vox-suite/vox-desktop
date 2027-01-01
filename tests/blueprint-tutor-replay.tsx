import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import {
  setThemePref,
  setAccent,
  useAccent,
  getThemePref,
  accents,
  type ThemePref,
  type Accent,
} from "@/lib/theme";
import { AudioLines } from "lucide-react";
import { Blueprint, typeset, type Step } from "@/features/blueprint/document";
import { BlueprintContext } from "@/features/blueprint/session";
import type { Ink, Timing } from "@/components/blueprint/ink";
import { Sheet } from "@/components/blueprint/sheet";
import { Button } from "@/components/ui/button";
import {
  PageContainer,
  PageHeader,
  PageBody,
} from "@/components/ui/page-container";
import "@/index.css";
import "katex/dist/katex.min.css";
import "@/components/blueprint/blueprint.css";

type Event = {
  ms: number;
  label: string;
  caption: string;
  review?: string;
  timing?: Timing;
  step?: Step;
  jump?: string;
  detail?: string;
  exercise?: number;
};
const {
  events,
  track,
  ink,
  previous,
}: {
  previous: boolean;
  events: Event[];
  track: string;
  ink: { ms: number; data: Ink }[];
} = JSON.parse(document.getElementById("recording")!.textContent!);
export function LiveReplay() {
  const accent = useAccent();
  const audio = useRef<HTMLAudioElement>(null);
  const [index, setIndex] = useState(0);
  const [pen, setPen] = useState<Ink>();
  const [overview, setOverview] = useState(false);
  const selectedStep = useRef<Event | undefined>(undefined);
  function seek(t: number, step?: Event) {
    selectedStep.current = step;
    setOverview(false);
    const a = audio.current!;
    a.currentTime = Math.max(0, t / 1000);
    void a.play();
  }
  const [store] = useState(() => new Blueprint());
  const active = events[index];
  const count = events.slice(0, index + 1).filter((e) => e.step).length;
  const written = events.filter((e) => e.step);
  useEffect(() => {
    const player = audio.current!;
    let frame = 0;
    function move() {
      const t = player.currentTime * 1000;
      // Show the selected row during the short audio lead-in, even while
      // the output device is starting. Keep its ink on the recorded clock.
      const target = selectedStep.current;
      if (target && (t < target.ms - 201 || t >= target.ms))
        selectedStep.current = undefined;
      const visibleAt = selectedStep.current?.ms ?? t;
      const n = Math.max(
        0,
        events.findLastIndex((e) => e.ms <= visibleAt),
      );
      setIndex(n);
      let lo = 0,
        hi = ink.length;
      while (lo < hi) {
        const m = (lo + hi) >>> 1;
        if (ink[m].ms <= t) lo = m + 1;
        else hi = m;
      }
      const point = ink[lo - 1];
      const activeStep = events
        .slice(0, n + 1)
        .reverse()
        .find((e) => e.step);
      const id = activeStep?.step?.id;
      if (id && ink.length) {
        if (point?.data.id !== id)
          setPen({
            ...activeStep?.timing,
            type: "ink",
            id,
            elapsed: 0,
            held: true,
          });
        else if (!point.data.done)
          setPen({
            ...activeStep?.timing,
            ...point.data,
            held: true,
            elapsed:
              point.data.elapsed +
              (point.data.held ? 0 : Math.min(95, t - point.ms)),
          });
        else setPen(undefined);
      } else setPen(undefined);
      const rows = events
        .slice(0, n + 1)
        .flatMap((e) => (e.step ? [e.step] : []));
      if (rows.length < store.snapshot().drawing.steps.length)
        store.apply([{ kind: "clear" }]);
      const start = store.snapshot().drawing.steps.length;
      if (start < rows.length) {
        const extra = rows.slice(start);
        store.apply(
          extra.map((s) => ({
            kind: "add" as const,
            id: s.id,
            label: s.label,
            math: s.math,
            note: s.note,
          })),
          extra.at(-1)?.id,
        );
        store.focus(rows.length - 1);
      }
      if (!player.paused) frame = requestAnimationFrame(move);
    }
    function sync() {
      cancelAnimationFrame(frame);
      move();
    }
    const triggers = ["play", "seeked", "pause", "ended"];
    triggers.forEach((name) => player.addEventListener(name, sync));
    sync();
    return () => {
      cancelAnimationFrame(frame);
      triggers.forEach((name) => player.removeEventListener(name, sync));
    };
  }, [store]);
  return (
    <BlueprintContext.Provider value={{ document: store, expand: () => {} }}>
      <PageContainer className="bp-page">
        <PageHeader className="flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
              <AudioLines className="size-4" />
              {previous
                ? "VOX / EARLIER CALL · WRITING PREVIEW"
                : "VOX / LIVE TUTOR REPLAY"}
            </div>
            <h1 className="text-xl font-semibold">Integration workshop</h1>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              aria-pressed={overview}
              onClick={() => {
                if (!overview) audio.current?.pause();
                setOverview(!overview);
              }}
            >
              {overview ? "Back to replay" : "Full sheet"}
            </Button>
            <select
              className="max-w-52 text-sm bg-surface border px-2 rounded-md"
              aria-label="Jump to a step"
              value={count}
              onChange={(evt) => {
                const target = written[Number(evt.target.value) - 1];
                seek(target ? target.ms - 200 : 0, target);
              }}
            >
              <option value={0}>Jump to a step</option>
              {written.map((e, i) => (
                <option key={e.step!.id} value={i + 1}>
                  {i + 1} · {e.step!.label}
                </option>
              ))}
            </select>
            {events
              .filter((e) => e.jump)
              .map((e) => (
                <Button
                  key={e.ms}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    seek(e.ms - (e.jump === "Interruption" ? 1200 : 300));
                  }}
                >
                  {e.jump}
                </Button>
              ))}
          </div>
        </PageHeader>
        <PageBody scroll={false} className="flex flex-col">
          <div className="bp-sheet">
            <div className="bp-legend">
              <span>{overview ? "Full sheet" : active.label}</span>
              <span className="text-xs">
                {overview
                  ? "Select a timestamp to hear that line"
                  : active.detail}
              </span>
              <span>
                {overview
                  ? written.length + " steps"
                  : "Step " + count + " / " + written.length}
              </span>
            </div>
            {overview ? (
              <div
                className="overflow-auto flex-1 min-h-0"
                aria-label="Complete lesson"
              >
                <div className="mx-auto max-w-4xl">
                  {written.map((event, i) => {
                    const step = event.step!;
                    const sec = Math.floor(event.ms / 1000);
                    return (
                      <article
                        key={step.id}
                        className="bp-line"
                        style={{ position: "relative" }}
                      >
                        <button
                          onClick={() => seek(event.ms - 200, event)}
                          className="bp-number cursor-pointer underline underline-offset-4"
                          aria-label={"Play step " + (i + 1)}
                        >
                          ▶ {Math.floor(sec / 60)}:
                          {String(sec % 60).padStart(2, "0")}
                        </button>
                        <div>
                          <h2>
                            {i + 1}. {step.label}
                          </h2>
                          {step.math && (
                            <div
                              className="bp-expression"
                              dangerouslySetInnerHTML={{
                                __html: typeset(step.math),
                              }}
                            />
                          )}
                          <p>{step.note}</p>
                          <div
                            className="mt-3 font-mono text-xs"
                            style={{ color: "var(--bp-line)" }}
                          >
                            {event.exercise && <>Problem {event.exercise} · </>}
                            {event.detail}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="relative flex-1 min-h-0" inert>
                {count ? (
                  <Sheet edit={() => {}} ink={pen} />
                ) : (
                  <div className="h-full grid place-content-center p-6 text-center">
                    <h2 className="text-2xl max-w-2xl font-semibold">
                      “{events[0].caption}”
                    </h2>
                    <p className="mt-4">
                      {index === 0
                        ? "Press play to start the call."
                        : active.label}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </PageBody>
        <footer className="bg-surface border-t px-5 py-4 flex flex-col gap-2">
          {active.review && (
            <div className="rounded-md border border-current px-3 py-2 text-sm font-semibold">
              {active.review}
            </div>
          )}
          <div className="text-sm">
            {active.timing?.words && pen?.words
              ? active.caption.split(/\s+/).map((word, i) => {
                  const [start, end] = active.timing!.words![i];
                  return (
                    <span
                      key={i}
                      style={{
                        opacity: pen.elapsed < start ? 0.55 : 1,
                        textDecoration:
                          pen.elapsed >= start && pen.elapsed < end
                            ? "underline"
                            : undefined,
                      }}
                    >
                      {word}{" "}
                    </span>
                  );
                })
              : active.caption}
          </div>
          <audio
            ref={audio}
            controls
            onPlay={() => setOverview(false)}
            preload="metadata"
            aria-label="Recorded call"
            className="w-full"
            src={track}
          />
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="mr-auto">
              {previous
                ? "Earlier Vox recording · Stroke timing reconstructed from audio · Original interruption speed"
                : "Synthetic student · Live Vox voice · Pen strokes follow the playback clock"}
            </span>
            <select
              aria-label="Appearance"
              className="bg-surface text-foreground border rounded-md px-2 py-1"
              defaultValue={getThemePref()}
              onChange={(e) => setThemePref(e.target.value as ThemePref)}
            >
              <option value="auto">System</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
            <select
              aria-label="Accent"
              className="bg-surface text-foreground border rounded-md px-2 py-1"
              value={accent}
              onChange={(e) => setAccent(e.target.value as Accent)}
            >
              {accents.map((name) => (
                <option key={name} value={name}>
                  {name[0].toUpperCase() + name.slice(1)}
                </option>
              ))}
            </select>
          </div>
        </footer>
      </PageContainer>
    </BlueprintContext.Provider>
  );
}
createRoot(document.getElementById("fixture")!).render(<LiveReplay />);

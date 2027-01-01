import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef } from "react";
import { Blueprint, type Step } from "@/features/blueprint/document";
import { BlueprintContext, useDrawing } from "@/features/blueprint/session";
import { Sheet } from "@/components/blueprint/sheet";
import { StepEditor } from "@/components/blueprint/step-editor";
import { Button } from "@/components/ui/button";
import {
  PageContainer,
  PageHeader,
  PageBody,
} from "@/components/ui/page-container";
import { Undo2, Redo2, AudioLines } from "lucide-react";
import "@/index.css";
import "katex/dist/katex.min.css";
import "@/components/blueprint/blueprint.css";

type Part = {
  problem: number;
  revised: boolean;
  note?: string;
  ms: number;
  rows: Pick<Step, "math" | "note" | "label">[];
  audio: string;
};
const { parts, timed }: { parts: Part[]; timed: string } = JSON.parse(
  document.getElementById("lesson")!.textContent!,
);
const store = new Blueprint();
const ids = parts.map((part) =>
  part.rows.map((_, i) => "p" + part.problem + "s" + i),
);
function append(store: Blueprint, p: number) {
  const part = parts[p];
  if (
    !store.receive(
      {
        token: store.context().token,
        operations: part.rows.map((row, i) => ({
          ...row,
          kind: "add",
          id: ids[p][i],
        })),
      },
      "",
    )
  )
    throw Error("Invalid recording");
}
for (let i = 0; i < parts.length; i++) append(store, i);
const initial = store.snapshot().revision;
store.focus(0);

function WritingReplay({ close }: { close: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [writing] = useState(() => new Blueprint());
  const [ms, setTime] = useState(0);
  const [length, setLength] = useState(0);
  useEffect(() => {
    const player = audio.current!;
    let frame = 0,
      n = 0;
    function tick() {
      const time = Math.round(player.currentTime * 1000);
      setTime(time);
      const wanted = parts.filter((p) => p.ms <= time).length;
      if (n > wanted) {
        writing.apply([{ kind: "clear" }]);
        n = 0;
      }
      while (n < wanted) append(writing, n++);
      setLength(writing.snapshot().drawing.steps.length);
      frame = requestAnimationFrame(tick);
    }
    tick();
    return () => cancelAnimationFrame(frame);
  }, [writing]);
  return (
    <BlueprintContext.Provider value={{ document: writing, expand: () => {} }}>
      <PageContainer className="bp-page">
        <PageHeader className="flex-wrap">
          <strong>Writing replay · Original speed</strong>
          <Button onClick={close}>Return to lesson</Button>
        </PageHeader>
        <PageBody className="flex flex-col" scroll={false}>
          <div className="bp-sheet">
            <div className="bp-legend">
              <span>{length} steps written</span>
              <span>{(ms / 1000).toFixed(1)} s after request</span>
            </div>
            <div className="relative min-h-0 flex-1" inert>
              {length ? (
                <Sheet edit={() => {}} />
              ) : (
                <div className="grid h-full place-items-center">
                  Waiting for the first solution…
                </div>
              )}
            </div>
          </div>
        </PageBody>
        <footer className="bg-surface px-5 py-3 flex items-center gap-3 flex-wrap">
          <div className="text-sm">
            Voice and equations at their recorded arrival times
          </div>
          <audio
            className="flex-1 min-w-60"
            aria-label="Writing timing"
            controls
            autoPlay
            ref={audio}
            src={timed}
          />
        </footer>
      </PageContainer>
    </BlueprintContext.Provider>
  );
}

export function Replay() {
  const [speed, setSpeed] = useState(false);
  if (speed) return <WritingReplay close={() => setSpeed(false)} />;
  return <Lesson show={() => setSpeed(true)} />;
}

function Lesson({ show }: { show: () => void }) {
  const { drawing, revision } = useDrawing();
  const audio = useRef<HTMLAudioElement>(null);
  const [part, choose] = useState(0);
  const [editing, edit] = useState<Step>();
  const [follow, setFollow] = useState(true);
  const last = useRef("");
  function focus(p: number, fraction = 0) {
    const group = ids[p];
    const id =
      group[Math.min(group.length - 1, Math.floor(group.length * fraction))];
    if (last.current === id) return;
    const i = store.snapshot().drawing.steps.findIndex((row) => row.id === id);
    if (i >= 0) store.focus(i);
    last.current = id;
  }
  function jump(p: number) {
    if (!audio.current) return;
    choose(p);
    last.current = "";
    focus(p);
    audio.current.src = parts[p].audio;
    void audio.current.play().catch(() => {});
  }
  return (
    <PageContainer className="bp-page">
      <PageHeader className="flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
            <AudioLines className="size-4" />
            VOX / BLUEPRINT
          </div>
          <h1 className="text-xl font-semibold">Integration, step by step</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={show}>
            Replay writing
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Undo"
            disabled={
              !store.canUndo ||
              revision === initial ||
              drawing.steps === original.steps
            }
            onClick={() => store.apply([{ kind: "undo" }])}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Redo"
            disabled={!store.canRedo}
            onClick={() => store.apply([{ kind: "redo" }])}
          >
            <Redo2 />
          </Button>
        </div>
      </PageHeader>
      <PageBody className="flex flex-col" scroll={false}>
        <div className="bp-sheet">
          <div className="bp-legend flex-wrap">
            <span>
              Problem {part + 1} / {parts.length}
            </span>
            <div className="flex gap-1 flex-wrap">
              {parts.map((v, p) => (
                <Button
                  size="icon-sm"
                  key={v.problem}
                  aria-label={"Play problem " + v.problem}
                  aria-pressed={p === part}
                  variant={p === part ? "default" : "ghost"}
                  onClick={() => jump(p)}
                >
                  {v.problem}
                </Button>
              ))}
            </div>
          </div>
          <div className="relative flex-1 min-h-0">
            <Sheet
              edit={(step) => {
                audio.current?.pause();
                edit(step);
              }}
            />
          </div>
        </div>
      </PageBody>
      {parts[part].note && (
        <div role="note" className="border-t bg-surface px-5 pt-3 pb-2 text-sm">
          {parts[part].note}
        </div>
      )}
      <footer className="flex items-center flex-wrap gap-3 border-t bg-surface px-5 py-3">
        <div className="grid gap-1">
          <strong className="text-sm">
            {parts[part].revised
              ? "Vox voice replay · Revised explanation"
              : "Vox voice replay"}
          </strong>
          <span className="text-xs text-muted-foreground">
            Recorded per problem · Approximate step timing
          </span>
        </div>
        <audio
          className="flex-1 min-w-60"
          aria-label="Vox explanation"
          ref={audio}
          controls
          preload="metadata"
          src={parts[0].audio}
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (follow && !editing && a.duration > 0)
              focus(part, a.currentTime / a.duration);
          }}
          onEnded={() => {
            if (part + 1 < parts.length) jump(part + 1);
          }}
        />
        <label className="text-sm inline-flex gap-2">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => {
              last.current = "";
              setFollow(e.target.checked);
            }}
          />
          Follow steps
        </label>
      </footer>
      {editing && <StepEditor step={editing} close={() => edit(undefined)} />}
    </PageContainer>
  );
}
const original = store.snapshot().drawing;
createRoot(document.getElementById("fixture")!).render(
  <BlueprintContext.Provider value={{ document: store, expand: () => {} }}>
    <Replay />
  </BlueprintContext.Provider>,
);

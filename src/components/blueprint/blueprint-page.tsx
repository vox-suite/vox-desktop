import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useState, useEffect } from "react";
import {
  Pencil,
  Plus,
  Undo2,
  Redo2,
  FilePlus2,
  ArrowRight,
} from "lucide-react";
import {
  PageContainer,
  PageHeader,
  PageBody,
} from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDrawing } from "@/features/blueprint/session";
import { podcast, type Step } from "@/features/blueprint/document";
import { StepEditor } from "./step-editor";
import { ScrollDrawing } from "./slideshow";
import "./slideshow.css";
import { Sheet } from "./sheet";
import { Diagram } from "./diagram";
import { BlueprintPrompt } from "./prompt";
import { useBlueprintVoice, type VoiceTransport } from "./voice";
import "katex/dist/katex.min.css";
import "./blueprint.css";

function DraftStudy() {
  return (
    <svg
      viewBox="0 0 396 220"
      className="bp-sketch"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
    >
      <defs>
        <pattern
          id="bp-hatch"
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 5L5 0"
            stroke="currentColor"
            opacity=".52"
            strokeWidth=".65"
          />
        </pattern>
      </defs>
      <path
        d="M40 90l234 117M356 90L122 207M40 150l237-119M356 150L119 31M198 9v200"
        opacity=".5"
        strokeDasharray="3 5"
      />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={"translate(198 " + (149 - i * 34) + ")"}>
          <path d="M-108 0L0 -54L108 0L0 54Z" fill="var(--bp-sheet)" />
          <path
            d="M-108 0L0 -54L108 0L0 54Z"
            fill="url(#bp-hatch)"
            opacity={i === 2 ? 0.25 : 0.9}
          />
          <path d="M-108 0v5L0 59L108 5v-5M0 54v5" />
        </g>
      ))}
      <g
        transform="matrix(1 .5 -1 .5 198 81)"
        strokeWidth="1.6"
        fill="var(--bp-sheet)"
      >
        <path d="M-40 -28H9V28H40M9 0h31M9 -28H40" />
        <rect x="-50" y="-39" width="30" height="22" rx="4" />
        <rect x="24" y="-39" width="26" height="22" rx="4" />
        <rect x="24" y="17" width="26" height="22" rx="4" />
        <circle r="6" cx="9" />
        <circle r="5" cx="37" />
      </g>
      <path d="M122 84L76 38H24M266 135l44 44h62M269 72l35-35h68" />
      {[
        [122, 84],
        [266, 135],
        [269, 72],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="3" fill="var(--bp-line)" />
      ))}
      <g
        stroke="none"
        fill="currentColor"
        fontSize="11"
        fontFamily="var(--font-mono)"
      >
        <text x="24" y="31">
          01
        </text>
        <text x="357" y="30">
          02
        </text>
        <text x="357" y="171">
          03
        </text>
      </g>
      <path
        d="M33 142h14m-7 -7v14M350 103h14m-7 -7v14M84 192h10m-5 -5v10"
        opacity=".65"
      />
    </svg>
  );
}
import { SessionMenu } from "./session-menu";

export default function BlueprintPage(props: {
  activeCall: boolean;
  voiceTransport?: VoiceTransport;
}) {
  const { document } = useDrawing();
  return <ActiveBlueprint key={document.id} {...props} />;
}

function ActiveBlueprint({
  activeCall,
  voiceTransport,
}: {
  activeCall: boolean;
  voiceTransport?: VoiceTransport;
}) {
  const voice = useBlueprintVoice(activeCall, voiceTransport);
  const {
    document: store,
    drawing,
    presentation,
    local,
    messages,
  } = useDrawing();
  const presenting = presentation && !voice.tutor;
  const [length, setLength] = useState("");
  const validLength =
    !length ||
    (Number.isInteger(Number(length)) &&
      Number(length) > 0 &&
      Number(length) <= 2048);
  const [graph, setGraph] = useState(store.view.graph);
  useEffect(() => {
    store.remember({ graph });
  }, [store, graph]);
  const graphAllowed =
    !voice.tutor &&
    drawing.steps.length <= 40 &&
    !drawing.steps.some((s) => s.angle != null || s.sketch?.length || s.note);
  const [editing, edit] = useState<Step | "new" | null>(null);
  const [title, rename] = useState<string | null>(null);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") ||
        (e.target instanceof Element &&
          e.target.closest(
            "input,textarea,[contenteditable=true],[role=dialog]",
          ))
      )
        return;
      e.preventDefault();
      store.apply([{ kind: e.shiftKey ? "redo" : "undo" }]);
    }
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      // A typed request can finish on its own sheet while we visit another.
      // Voice detaches separately and always invalidates its receipt token.
      if (!store.snapshot().busy) store.invalidate();
    };
  }, [store]);
  return (
    <PageContainer className="vox-canvas-panel bp-page">
      <PageHeader className="flex-wrap gap-2">
        <div className="no-drag flex items-center gap-2">
          <h1 className="vox-page-title">Blueprint</h1>
          <SessionMenu />
          {messages.length > 0 && (
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" size="sm">
                  History
                </Button>
              </DialogTrigger>
              <DialogContent className="no-drag">
                <DialogTitle>Conversation</DialogTitle>
                <DialogDescription className="truncate">
                  {drawing.title}
                </DialogDescription>
                <div
                  className="grid gap-4 max-h-[60vh] overflow-auto"
                  ref={(el) => {
                    if (el) el.scrollTop = el.scrollHeight;
                  }}
                >
                  {messages.map(({ from, text }, i) => (
                    <div key={i} className="break-words text-sm">
                      <div className="mb-1 text-xs font-semibold text-muted-foreground">
                        {from === "user" ? "You" : "Vox"}
                      </div>
                      {text}
                    </div>
                  ))}
                </div>
              </DialogContent>
            </Dialog>
          )}
        </div>
        <div className="no-drag flex flex-wrap items-center gap-1">
          {!activeCall && store.mark && (
            <span className="text-xs text-muted-foreground">
              Problem {store.mark.lesson.exercise} of {store.mark.lesson.total}{" "}
              · Start a call to resume
            </span>
          )}
          {voice.controls}
          <Button
            size="icon"
            variant="ghost"
            disabled={!store.canUndo}
            aria-label="Undo"
            title="Undo"
            onClick={() => store.apply([{ kind: "undo" }])}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={!store.canRedo}
            aria-label="Redo"
            title="Redo"
            onClick={() => store.apply([{ kind: "redo" }])}
          >
            <Redo2 />
          </Button>
          {drawing.steps.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="New drawing"
              title="New drawing (undo to restore)"
              onClick={() => store.apply([{ kind: "clear" }])}
            >
              <FilePlus2 />
            </Button>
          )}
          <Button variant="glass" size="sm" onClick={() => edit("new")}>
            <Plus />
            Add step
          </Button>
        </div>
      </PageHeader>
      {local === "failed" && (
        <div
          role="alert"
          className="no-drag flex items-center justify-between gap-2 border-b p-2 text-xs text-warning"
        >
          This Mac couldn’t save your latest changes. Keep the session open.
          <Button
            size="xs"
            variant="outline"
            onClick={() => store.saveLocal?.(true)}
          >
            Retry
          </Button>
        </div>
      )}
      <PageBody className="no-drag flex flex-col">
        <div className="bp-sheet">
          <div className="bp-legend">
            {title === null ? (
              <button
                className="flex min-w-0 items-center gap-2"
                aria-label="Rename drawing"
                onClick={() => rename(drawing.title)}
              >
                <span className="truncate">{drawing.title}</span>
                <Pencil className="size-3 shrink-0" />
              </button>
            ) : (
              <Input
                autoFocus
                className="max-w-xs"
                maxLength={160}
                value={title}
                aria-label="Drawing title"
                onChange={(e) => rename(e.target.value)}
                onBlur={() => {
                  if (title.trim() && title.trim() !== drawing.title)
                    store.apply([{ kind: "title", label: title }]);
                  rename(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") {
                    e.preventDefault();
                    rename(null);
                  }
                }}
              />
            )}
            {drawing.steps.length > 0 && !voice.tutor && (
              <Button
                size="xs"
                variant="outline"
                className="ml-auto text-foreground"
                onClick={() => {
                  store.present(!presenting);
                  setGraph(false);
                }}
              >
                {presenting ? "Sheet view" : "Scroll view"}
              </Button>
            )}
            {drawing.steps.length > 0 && graphAllowed && !presenting && (
              <Button
                variant="outline"
                size="xs"
                className="ml-auto text-foreground"
                onClick={() => setGraph(!graph)}
              >
                {graph ? "Sheet view" : "Flow view"}
              </Button>
            )}
          </div>
          <div className="relative flex min-h-0 flex-1">
            {drawing.steps.length ? (
              presenting ? (
                <ScrollDrawing />
              ) : graph && graphAllowed ? (
                <Diagram edit={edit} />
              ) : (
                <Sheet edit={edit} ink={voice.ink} />
              )
            ) : (
              <div className="bp-empty">
                <DraftStudy />
                {voice.tutor ? (
                  <>
                    <h2>What would you like to learn?</h2>
                    <p>
                      Ask for a worked example. Interrupt anytime to ask why.
                    </p>
                  </>
                ) : (
                  <>
                    <h2>What should we draw?</h2>
                    <p>Ask Vox to write, calculate or sketch on this sheet.</p>
                    <label className="mt-3 flex items-center gap-3 text-sm">
                      Example length
                      <Input
                        aria-label="Example length"
                        className="w-28 text-foreground"
                        type="number"
                        min="1"
                        max="2048"
                        aria-invalid={!validLength}
                        placeholder="Default"
                        value={length}
                        onChange={(e) => setLength(e.target.value)}
                      />
                      <span className="text-xs">
                        {validLength ? "1–2,048" : "Enter 1–2,048 whole lines"}
                      </span>
                    </label>
                    <div className="bp-examples">
                      <button
                        disabled={!validLength}
                        onClick={() => {
                          setGraph(false);
                          store.apply([
                            {
                              kind: "sheet",
                              topic: "integrals",
                              count: Number(length || 24),
                            },
                          ]);
                        }}
                      >
                        Worked integrals <ArrowRight className="size-4" />
                      </button>
                      <button
                        disabled={!validLength}
                        onClick={() => {
                          setGraph(false);
                          store.apply([
                            {
                              kind: "sheet",
                              topic: "engine",
                              count: Number(length || 12),
                            },
                          ]);
                        }}
                      >
                        Four-stroke engine <ArrowRight className="size-4" />
                      </button>
                      <button
                        onClick={() => {
                          setGraph(false);
                          store.apply(podcast);
                        }}
                      >
                        Podcast plan <ArrowRight className="size-4" />
                      </button>
                    </div>
                    {!activeCall && (
                      <p className="mt-4 text-xs">
                        Start Talk to Vox to use Live tutor.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="bp-composer">
          <BlueprintPrompt tutor={voice.tutor ? voice : undefined} />
        </div>
      </PageBody>
      {editing && (
        <StepEditor
          step={editing === "new" ? undefined : editing}
          close={() => edit(null)}
        />
      )}
    </PageContainer>
  );
}

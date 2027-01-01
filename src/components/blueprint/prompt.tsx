import { useState } from "react";
import { ArrowUp, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDrawing, requestPlan } from "@/features/blueprint/session";

import type { useBlueprintVoice } from "./voice";
export function BlueprintPrompt({
  tutor,
}: { tutor?: ReturnType<typeof useBlueprintVoice> } = {}) {
  const { document: store, notice, busy, selected, drawing } = useDrawing();
  const [value, update] = useState(store.view.draft);
  function setValue(next: string) {
    store.remember({ draft: next });
    update(next);
  }
  const step = drawing.steps.find((s) => s.id === selected);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      {tutor && (
        <div className="text-xs text-muted-foreground" role="status">
          {tutor.lesson && (
            <>
              Problem {tutor.lesson.exercise} of {tutor.lesson.total} ·{" "}
            </>
          )}
          {!tutor.ready
            ? "Connecting tutor…"
            : tutor.status === "paused"
              ? "Paused · Ask another question or say “continue”"
              : tutor.status === "running"
                ? "Live tutor · Interrupt to ask about this step"
                : "Live tutor · Speak or type a question"}
        </div>
      )}
      {!tutor && step && (
        <div className="truncate text-xs text-muted-foreground">
          Selected · {step.label}
        </div>
      )}
      <div
        aria-live="polite"
        className="max-h-20 overflow-auto text-sm break-words"
      >
        {busy ? "Vox is drawing…" : notice}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!value.trim() || busy) return;
          if (tutor) {
            if (!tutor.ready) return;
            store.record("user", value.trim());
            tutor.say(value.trim());
          } else void store.ask(value.trim(), requestPlan);
          setValue("");
        }}
      >
        <Input
          aria-label="Ask Vox to draw or edit"
          className="h-10 flex-1"
          value={value}
          maxLength={1000}
          placeholder={
            tutor
              ? "Ask Vox to teach or explain a step…"
              : drawing.steps.length
                ? "Ask Vox to revise this sheet…"
                : "Ask Vox to draw or write…"
          }
          onChange={(e) => setValue(e.target.value)}
        />
        <Button
          size="icon-lg"
          className="size-10"
          aria-label="Send to Vox"
          disabled={busy || !value.trim() || (!!tutor && !tutor.ready)}
        >
          <ArrowUp />
        </Button>
      </form>
    </div>
  );
}
export function InlineBlueprint() {
  const { drawing, expand, document: store, selected } = useDrawing();
  return (
    <section
      aria-label="Blueprint draft"
      className="grid gap-2 border-t border-border pt-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="vox-section-title">Blueprint</h3>
        <Button variant="ghost" size="sm" onClick={expand}>
          <Maximize2 />
          Expand
        </Button>
      </div>
      {drawing.steps.length > 0 && (
        <>
          <strong className="break-words">{drawing.title}</strong>
          <ol className="grid max-h-44 overflow-auto">
            {drawing.steps.slice(0, 32).map((s, i) => (
              <li key={s.id} className="min-w-0">
                <Button
                  className="w-full justify-start"
                  size="sm"
                  variant={selected === s.id ? "secondary" : "ghost"}
                  aria-pressed={selected === s.id}
                  onClick={() => store.select(s.id)}
                >
                  <span className="font-mono">{i + 1}</span>
                  <span className="truncate">{s.label}</span>
                </Button>
              </li>
            ))}
          </ol>
        </>
      )}
      <BlueprintPrompt key={store.id} />
    </section>
  );
}

import { Textarea } from "@/components/ui/textarea";
import { useState, useRef, useEffect } from "react";
import { ArrowUp, Maximize2, Layers3 } from "lucide-react";
import { Button } from "@/components/ui/button";

import { useDrawing, requestPlan } from "@/features/blueprint/session";

import type { useBlueprintVoice } from "./voice";
export function BlueprintPrompt({
  tutor,
  inline = false,
}: { tutor?: ReturnType<typeof useBlueprintVoice>; inline?: boolean } = {}) {
  const {
    document: store,
    notice,
    busy,
    selected,
    drawing,
    messages,
  } = useDrawing();
  const generating = busy || tutor?.pending;
  const [value, update] = useState(store.view.draft);
  function setValue(next: string) {
    store.remember({ draft: next });
    update(next);
  }
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [messages, generating, notice]);
  const last = messages.at(-1);
  const shownInThread = !inline && last?.from === "vox" && last.text === notice;
  const step = drawing.steps.find((s) => s.id === selected);
  return (
    <div className={inline ? "grid min-w-0 grid-cols-1 gap-2" : "bp-chat"}>
      {!inline && (
        <div className="bp-thread" ref={thread} aria-live="polite">
          {messages.map((message, i) => (
            <div className="bp-message" data-from={message.from} key={i}>
              <small>{message.from === "user" ? "You" : "Vox"}</small>
              <span>{message.text}</span>
            </div>
          ))}
          {generating && (
            <div className="bp-message" data-from="vox" aria-hidden="true">
              <small>Vox</small>
              <span className="bp-typing">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
        </div>
      )}
      {inline && generating && <div role="status">Vox is generating…</div>}
      {!generating && !shownInThread && notice && (
        <div
          role="status"
          className="max-h-20 overflow-auto text-sm break-words"
        >
          {notice}
        </div>
      )}
      <form
        className="bp-composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!value.trim() || generating) return;
          if (tutor) {
            if (!tutor.ready) return;
            store.record("user", value.trim());
            tutor.say(value.trim());
          } else void store.ask(value.trim(), requestPlan);
          setValue("");
        }}
      >
        <Textarea
          className="rounded-none border-0 bg-transparent! p-0 shadow-none focus-visible:ring-0"
          rows={2}
          aria-label="Ask Vox to draw or edit"
          value={value}
          maxLength={1000}
          placeholder="Ask Vox…"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Layers3 size={14} />
            <span className="truncate">
              {tutor
                ? "Voice connected"
                : step?.label === "Whiteboard"
                  ? "Blueprint"
                  : (step?.label ?? "Blueprint")}
            </span>
          </span>
          <Button
            size="icon-lg"
            className="size-8 rounded-full"
            aria-label="Send to Vox"
            disabled={generating || !value.trim() || (!!tutor && !tutor.ready)}
          >
            <ArrowUp />
          </Button>
        </div>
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
      <BlueprintPrompt key={store.id} inline />
    </section>
  );
}

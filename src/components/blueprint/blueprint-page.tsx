import {
  openByVoice,
  type WorkspaceCommand,
} from "@/features/blueprint/open-by-voice";
import { VoxStatusLogo } from "@/components/vox-status-logo";
import { useState, useEffect, useEffectEvent } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  Cloud,
  MessageCircleMore,
  Undo2,
  Redo2,
  Workflow,
} from "lucide-react";
import {
  PageContainer,
  PageHeader,
  PageBody,
} from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { useDrawing } from "@/features/blueprint/session";
import { type Blueprint } from "@/features/blueprint/document";
import { boardTitle } from "@/features/blueprint/title";
import { BlueprintLibrary } from "./library";
import { BoardTools, Whiteboard } from "./whiteboard";
import { PenFeedback } from "./pen-check";
import { NarratedRig } from "./narrated-rig";
import { ScrollDrawing } from "./slideshow";
import { Sheet } from "./sheet";
import { Diagram } from "./diagram";
import { BlueprintPrompt } from "./prompt";
import { desktop, useBlueprintVoice, type VoiceTransport } from "./voice";
import "katex/dist/katex.min.css";
import "./blueprint.css";
import "./slideshow.css";
import "./library.css";

type Props = {
  request?: WorkspaceCommand;
  activeCall: boolean;
  voiceTransport?: VoiceTransport;
  chatHost?: HTMLDivElement | null;
  openChat?: () => void;
  closeChat?: () => void;
};
export default function BlueprintPage(props: Props) {
  const { document: doc, sessions } = useDrawing();
  const [library, browse] = useState(!!sessions);
  function enter(next?: Blueprint) {
    if (next) {
      if (!next.snapshot().tool) next.setTool("pen");
      sessions?.open(next);
    } else sessions?.create();
    props.closeChat?.();
    setError("");
    browse(false);
  }
  const [handled, finish] = useState<string>();
  const [error, setError] = useState("");
  const request =
    props.activeCall && props.request?.id !== handled
      ? props.request
      : undefined;
  const resolve = useEffectEvent((command: WorkspaceCommand) =>
    openByVoice(command, sessions?.items ?? [], sessions?.device),
  );
  const complete = useEffectEvent(
    (command: WorkspaceCommand, sheet?: Blueprint, failure?: string) => {
      finish(command.id);
      setError(failure ?? "");
      if (sheet) {
        sheet.handoff = command.id;
        enter(sheet);
      } else {
        if (failure)
          void (props.voiceTransport ?? desktop)
            .decline?.(command.id)
            .catch(() => {});
        browse(true);
      }
    },
  );
  useEffect(() => {
    if (!request) return;
    let live = true;
    if (request.mode === "library")
      queueMicrotask(() => {
        if (live) complete(request);
      });
    else
      void resolve(request)
        .then((sheet) => {
          if (live) complete(request, sheet);
        })
        .catch((e) => {
          if (live)
            complete(
              request,
              undefined,
              e instanceof Error && /^(Choose |Finish )/.test(e.message)
                ? e.message
                : "Couldn’t check your library. Select a blueprint to continue.",
            );
        });
    return () => {
      live = false;
    };
  }, [request]);
  if (request)
    return (
      <PageContainer className="bp-page">
        <div
          role="status"
          className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <VoxStatusLogo size={22} state="connecting" />
          Opening Blueprint…
        </div>
      </PageContainer>
    );
  if (library) return <BlueprintLibrary enter={enter} notice={error} />;
  return (
    <ActiveBlueprint
      key={doc.id}
      {...props}
      back={
        sessions
          ? () => {
              props.closeChat?.();
              browse(true);
            }
          : undefined
      }
    />
  );
}
const blank = { id: "blank", label: "", x: 0, y: 0 };
function ActiveBlueprint({
  activeCall,
  voiceTransport,
  chatHost,
  openChat,
  back,
}: Props & { back?: () => void }) {
  const voice = useBlueprintVoice(activeCall, voiceTransport);
  const {
    document: store,
    drawing,
    presentation,
    busy,
    cloud,
    local,
    notice,
  } = useDrawing();
  const generating = busy || voice.pending;
  const speakingId =
    voice.ink?.id ??
    (voice.status === "running" && voice.tutor && !presentation
      ? store.snapshot().selected
      : null);
  const speaking = speakingId
    ? drawing.steps.find(
        (s) =>
          s.id === speakingId &&
          !s.math &&
          !s.question &&
          s.scene?.some((row) => row[0] === "rig"),
      )
    : undefined;
  const [chatVisible, showChat] = useState(false);
  const [graph, setGraph] = useState(store.view.graph);
  useEffect(() => store.remember({ graph }), [graph, store]);
  const free =
    drawing.steps.length === 1 &&
    drawing.steps[0].label === "Whiteboard" &&
    !drawing.steps[0].scene &&
    !drawing.steps[0].sketch?.length &&
    !drawing.steps[0].math;
  const hasQuestions = drawing.steps.some((s) => s.question);
  const graphAllowed =
    !hasQuestions &&
    !voice.tutor &&
    !presentation &&
    !free &&
    drawing.steps.length > 1 &&
    drawing.steps.length <= 40 &&
    !drawing.steps.some(
      (s) =>
        s.angle != null ||
        s.scene ||
        s.sketch?.length ||
        s.marks?.length ||
        s.note,
    );
  const title = boardTitle(drawing, store.snapshot().messages);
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
      if (!store.snapshot().busy) store.invalidate();
    };
  }, [store]);
  const chat = <BlueprintPrompt tutor={voice.tutor ? voice : undefined} />;
  return (
    <PageContainer className="vox-canvas-panel bp-page">
      <PageHeader className="flex-wrap gap-2">
        <div className="no-drag flex min-w-0 flex-1 items-center gap-2">
          {back && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="All blueprints"
              title="All blueprints"
              onClick={back}
            >
              <ChevronLeft />
            </Button>
          )}
          <h1 className="vox-page-title truncate" title={title}>
            {title}
          </h1>
        </div>
        <div className="no-drag flex flex-wrap items-center gap-1">
          {cloud.status === "saved" && (
            <span
              role="status"
              aria-label="Saved to cloud"
              title="Saved to cloud"
            >
              <Cloud size={16} className="text-muted-foreground" />
            </span>
          )}
          {cloud.status === "saving" && (
            <span className="text-xs text-muted-foreground">Saving…</span>
          )}
          {voice.controls}
          {graphAllowed && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Flow view"
              aria-pressed={graph}
              onClick={() => setGraph(!graph)}
            >
              <Workflow />
            </Button>
          )}
          {!speaking &&
            voice.lesson &&
            (voice.ink || voice.status === "paused") && (
              <span
                className="text-xs text-muted-foreground"
                aria-label="Lesson progress"
              >
                Problem {voice.lesson.exercise} of {voice.lesson.total}
              </span>
            )}
          <BoardTools watch={voice.ready ? voice.watch : undefined} />
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={!store.canUndo}
            aria-label="Undo"
            title="Undo"
            onClick={() => store.apply([{ kind: "undo" }])}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={!store.canRedo}
            aria-label="Redo"
            title="Redo"
            onClick={() => store.apply([{ kind: "redo" }])}
          >
            <Redo2 />
          </Button>
          {!chatHost && !chatVisible && (
            <Button
              size="sm"
              variant="glass"
              onClick={openChat ?? (() => showChat(true))}
            >
              <MessageCircleMore />
              Chat
            </Button>
          )}
        </div>
      </PageHeader>
      {local === "failed" && (
        <div
          role="alert"
          className="flex items-center justify-between p-2 text-xs text-warning"
        >
          Couldn’t save this blueprint.
          <Button
            size="xs"
            variant="outline"
            onClick={() => store.saveLocal?.(true)}
          >
            Retry
          </Button>
        </div>
      )}
      {(cloud.status === "failed" || cloud.status === "conflict") && (
        <div
          role="alert"
          className="no-drag flex items-center justify-between gap-2 border-b p-2 text-xs text-warning"
        >
          {cloud.status === "conflict"
            ? "Another device changed this sheet. This version is unsaved."
            : local === "saved"
              ? "Saved on this Mac. Cloud sync is unavailable."
              : "Not saved to the server. Keep this sheet open."}
          <Button
            size="xs"
            variant="outline"
            onClick={() => store.retrySave?.()}
          >
            {cloud.status === "conflict" ? "Save a copy" : "Retry save"}
          </Button>
        </div>
      )}
      <PageBody className="no-drag flex min-w-0" scroll={false}>
        <div className="bp-sheet relative">
          {voice.ready && <PenFeedback watch={voice.watch} />}
          {!chatVisible && !chatHost && notice && (
            <div
              role="status"
              className="border-b bg-surface px-4 py-2 text-sm"
            >
              {notice}
            </div>
          )}
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            {generating && (
              <div className="bp-generating" role="status">
                <VoxStatusLogo size={22} state="connecting" />
                Vox is generating…
              </div>
            )}
            {!drawing.steps.length ? (
              <Whiteboard step={blank} blank stage />
            ) : free ? (
              <Whiteboard step={drawing.steps[0]} stage />
            ) : speaking ? (
              <NarratedRig step={speaking} ink={voice.ink} />
            ) : presentation && !voice.ink && !hasQuestions ? (
              <ScrollDrawing />
            ) : graph && graphAllowed ? (
              <Diagram />
            ) : (
              <Sheet ink={voice.ink} />
            )}
          </div>
        </div>
        {chatHost
          ? createPortal(chat, chatHost)
          : chatVisible && (
              <aside className="bp-standalone-chat">
                <div className="flex items-center justify-between border-b px-4 py-2">
                  <strong>Vox</strong>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => showChat(false)}
                    aria-label="Close chat"
                  >
                    Close
                  </Button>
                </div>
                {chat}
              </aside>
            )}
      </PageBody>
    </PageContainer>
  );
}

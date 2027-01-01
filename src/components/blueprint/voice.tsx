import { responseSchema } from "@/features/blueprint/document";
import { isInk } from "@/features/blueprint/board";
import { frozenInk, bookmarkSchema } from "@/features/blueprint/bookmark";
import { useEffect, useState, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { AudioLines, GraduationCap, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDrawing } from "@/features/blueprint/session";
import type { Blueprint } from "@/features/blueprint/document";

type Mode = "off" | "edit" | "tutor";
type Status = "ready" | "running" | "paused" | "done";
import type { Ink, Timing } from "./ink";
type Progress = { exercise: number; total: number };
type Packet =
  | Ink
  | {
      type: "blueprint_transcript";
      text: string;
      sheet_session: string;
      token: string;
    }
  | { type: "blueprint_restore_failed"; token: string }
  | (Timing & {
      checkpoint?: string;
      resume?: string;
      offset?: number;
      duration?: number;
      type?: "blueprint";
      lesson?: Progress;
      reply: string;
      blueprint: unknown;
      tutor?: Status | null;
    });
type Context = ReturnType<Blueprint["context"]> & {
  tutor: boolean;
  sheet_session?: string;
  keep_lesson?: boolean;
  restore?: { ticket: string; elapsed: number };
};
export interface VoiceTransport {
  listen: (receive: (payload: Packet) => void) => Promise<() => void>;
  send: (context: Context | null) => Promise<void>;
  say: (text: string) => Promise<void>;
}
const desktop: VoiceTransport = {
  listen: (receive) =>
    listen<Packet>("vox-blueprint", ({ payload }) => receive(payload)),
  send: (context) => invoke("set_blueprint_context", { context }),
  say: (text) => invoke("send_desktop_text", { text }),
};

// Same-call navigation can restore tutor mode automatically. A new call
// requires explicit opt-in before sending a saved checkpoint to Bridge.
const checkpoints = new WeakMap<
  Blueprint,
  {
    call: object;
    revision: number;
    selected: string | null;
    ink?: Ink;
    lesson?: Progress;
  }
>();

export function useBlueprintVoice(
  activeCall: boolean,
  transport: VoiceTransport = desktop,
) {
  const { document: store, sessions, revision, selected } = useDrawing();
  const call = sessions?.call;
  const [saved] = useState(() => {
    const entry = checkpoints.get(store);
    return activeCall &&
      entry &&
      entry.call === call &&
      entry.revision === revision &&
      entry.selected === selected
      ? entry
      : undefined;
  });
  const [ink, setInk] = useState<Ink | undefined>(saved?.ink);
  const [lesson, setLesson] = useState<Progress | undefined>(saved?.lesson);
  function resetWriting() {
    setInk(undefined);
    setLesson(undefined);
  }
  const [requested, choose] = useState<Mode>(saved ? "tutor" : "off");
  const [status, setStatus] = useState<Status>(saved ? "paused" : "ready");
  const [ready, setReady] = useState(false);
  const localQueue = useRef(Promise.resolve());
  const queue = sessions?.queue ?? localQueue;
  const mode = activeCall ? requested : "off";
  const tutor = mode === "tutor";
  useEffect(() => {
    if (
      call &&
      tutor &&
      lesson &&
      (status === "paused" ||
        status === "running" ||
        (status === "done" && ink))
    ) {
      checkpoints.set(store, {
        call,
        revision,
        selected,
        lesson,
        ink: ink && { ...ink, held: true },
      });
    } else checkpoints.delete(store);
  }, [store, call, tutor, revision, selected, ink, lesson, status]);
  function change(next: Mode) {
    store.setTool(null);
    if (tutor) store.endTutor();
    if (!tutor && next === "tutor" && store.mark) {
      setInk(frozenInk(store.mark));
      setLesson(store.mark.lesson);
      setStatus("paused");
    } else {
      resetWriting();
      setStatus("ready");
    }
    setReady(false);
    store.notice("");
    choose(next === mode ? "off" : next);
  }
  useEffect(() => {
    if (mode === "off") return;
    let active = true;
    let sent = "";
    let sentRevision = -1;
    let applying = false;
    let unsubscribe: (() => void) | undefined;
    let remove: (() => void) | undefined;
    function failed(error: unknown) {
      if (!active) return;
      store.notice(String(error));
      choose("off");
    }
    function sync() {
      const { token, revision } = store.snapshot();
      if (!active || (sent === token && sentRevision === revision)) return;
      if (sent && sent !== token && tutor && !applying) {
        setStatus("ready");
        resetWriting();
      }
      const context = {
        ...store.context(),
        tutor,
        ...(call && { sheet_session: store.voiceKey, keep_lesson: true }),
        ...(!sent &&
          tutor &&
          store.mark && {
            restore: { ticket: store.mark.ticket, elapsed: store.mark.elapsed },
          }),
      };
      sent = context.token;
      sentRevision = revision;
      queue.current = queue.current
        .then(async () => {
          if (!active) return;
          await transport.send(context);
          if (active) setReady(true);
        })
        .catch(failed);
    }
    void transport
      .listen((packet) => {
        if (packet.type === "blueprint_transcript") {
          if (
            active &&
            packet.sheet_session === store.voiceKey &&
            packet.token === store.snapshot().token
          )
            store.record("user", packet.text);
          return;
        }
        if (packet.type === "blueprint_restore_failed") {
          if (active && store.snapshot().token === packet.token) {
            store.checkpoint();
            resetWriting();
            setStatus("ready");
            store.notice(
              "The original audio is unavailable. Ask Vox to continue from the selected line.",
            );
          }
          return;
        }
        if (packet.type === "ink") {
          if (active && tutor && store.snapshot().selected === packet.id) {
            store.tick(packet.id, packet.elapsed, !!packet.done);
            setInk((prev) =>
              prev?.id !== packet.id
                ? prev
                : packet.done
                  ? undefined
                  : { ...prev, ...packet },
            );
            if (packet.interrupted) setStatus("paused");
          }
          return;
        }
        if (
          !active ||
          typeof packet.reply !== "string" ||
          !!packet.tutor !== tutor
        )
          return;
        applying = true;
        try {
          if (!tutor) {
            store.receive(packet.blueprint, packet.reply);
            return;
          }
          // A side answer arrives at speech onset. Keep the current line,
          // its word cursor and the audio checkpoint for Continue.
          const batch = responseSchema.safeParse(packet.blueprint);
          if (
            batch.success &&
            batch.data.operations.length &&
            batch.data.operations.every(isInk)
          ) {
            if (store.receive(packet.blueprint, packet.reply) && packet.tutor)
              setStatus(packet.tutor);
            return;
          }
          const previous = store.snapshot().revision;
          const accepted = store.receiveLesson(
            packet.blueprint,
            packet.reply,
            !!packet.resume,
          );
          if (accepted === "invalid") {
            failed(
              "Vox couldn’t write this step. The lesson stopped. Try a simpler equation.",
            );
          } else if (accepted === "accepted" && packet.tutor) {
            const id = store.snapshot().selected;
            if (
              packet.lesson &&
              id &&
              (previous !== store.snapshot().revision || packet.resume === id)
            ) {
              if (!packet.resume) {
                if (packet.checkpoint) {
                  const mark = bookmarkSchema.safeParse({
                    id,
                    ticket: packet.checkpoint,
                    elapsed: 0,
                    duration: packet.duration,
                    words: packet.words,
                    cues: packet.cues,
                    lesson: packet.lesson,
                    ended: packet.tutor === "done",
                  });
                  if (mark.success) store.checkpoint(mark.data);
                }
                store.record("vox", packet.reply);
              }
              setInk({
                type: "ink",
                id,
                elapsed: packet.offset ?? 0,
                duration: packet.duration,
                held: true,
                words: packet.words,
                cues: packet.cues,
              });
              if (packet.resume) store.notice("");
            }
            setLesson(packet.lesson ?? undefined);
            setStatus(packet.tutor);
          }
        } finally {
          applying = false;
        }
      })
      .then((off) => {
        if (!active) {
          off();
          return;
        }
        remove = off;
        unsubscribe = store.subscribe(sync);
        sync();
      })
      .catch(failed);
    return () => {
      active = false;
      unsubscribe?.();
      remove?.();
      queue.current = queue.current
        .then(() => transport.send(null))
        .catch(() => {});
      store.invalidate();
    };
  }, [mode, tutor, store, transport, queue, call]);
  // A new call must always opt in again.
  const [lastCall, remember] = useState(activeCall);
  if (lastCall !== activeCall) {
    remember(activeCall);
    choose("off");
    setStatus("ready");
    resetWriting();
    setReady(false);
  }
  function say(text: string) {
    if (!ready || !tutor) return;
    const token = store.snapshot().token;
    queue.current = queue.current
      .then(async () => {
        if (token !== store.snapshot().token) return;
        await transport.say(text);
      })
      .catch(() =>
        store.notice("Couldn’t send the question. Check your call."),
      );
  }
  const controls = activeCall && (
    <>
      {!tutor && (
        <Button
          size="sm"
          variant={mode === "edit" ? "default" : "outline"}
          aria-pressed={mode === "edit"}
          onClick={() => change("edit")}
        >
          <AudioLines />
          Voice edits
        </Button>
      )}
      <Button
        size="sm"
        variant={tutor ? "default" : "outline"}
        aria-pressed={tutor}
        onClick={() => change("tutor")}
        title="Teach one step at a time during this call"
      >
        <GraduationCap />
        {tutor ? "End tutor" : store.mark ? "Resume tutor" : "Live tutor"}
      </Button>
      {tutor &&
        ready &&
        (status === "running" || (status === "done" && ink)) && (
          <Button size="sm" variant="outline" onClick={() => say("Pause")}>
            <Pause />
            Pause
          </Button>
        )}
      {tutor && ready && status === "paused" && (
        <Button size="sm" variant="outline" onClick={() => say("Continue")}>
          <Play />
          Continue
        </Button>
      )}
    </>
  );
  return {
    controls,
    tutor,
    ready,
    say,
    status,
    ink: tutor ? ink : frozenInk(store.mark),
    lesson,
  };
}

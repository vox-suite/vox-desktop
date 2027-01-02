import { responseSchema } from "@/features/blueprint/document";
import { isInk } from "@/features/blueprint/board";
import { frozenInk, bookmarkSchema } from "@/features/blueprint/bookmark";
import {
  PenReview,
  type Receipt,
  type Check,
} from "@/features/blueprint/handwriting";
import { useEffect, useState, useRef, useMemo } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDrawing } from "@/features/blueprint/session";
import type { Blueprint } from "@/features/blueprint/document";

type Mode = "off" | "tutor";
type Status = "ready" | "running" | "paused" | "done";
import type { Ink, Timing } from "./ink";
type Progress = { exercise: number; total: number };
type Packet =
  | Receipt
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
  handoff?: string;
  tutor: boolean;
  sheet_session?: string;
  keep_lesson?: boolean;
  watch?: Check;
  restore?: { ticket: string; elapsed: number };
};
export interface VoiceTransport {
  listen: (receive: (payload: Packet) => void) => Promise<() => void>;
  send: (context: Context | null) => Promise<void>;
  decline?: (id: string) => Promise<void>;
  say: (text: string) => Promise<void>;
}
export const desktop: VoiceTransport = {
  listen: (receive) =>
    listen<Packet>("vox-blueprint", ({ payload }) => receive(payload)),
  send: (context) => invoke("set_blueprint_context", { context }),
  decline: (handoff) =>
    invoke("set_blueprint_context", { context: { handoff, declined: true } }),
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
  const watch = useMemo(() => new PenReview(store), [store]);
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
  const [ink, setInk] = useState<Ink | undefined>(
    saved?.ink ?? frozenInk(store.mark),
  );
  const [lesson, setLesson] = useState<Progress | undefined>(
    saved?.lesson ?? store.mark?.lesson,
  );
  function resetWriting() {
    setInk(undefined);
    setLesson(undefined);
  }
  const [requested, choose] = useState<Mode>(activeCall ? "tutor" : "off");
  const [status, setStatus] = useState<Status>(
    saved || (store.mark && activeCall) ? "paused" : "ready",
  );
  const [ready, setReady] = useState(false);
  const [waiting, waitForReply] = useState<string>();
  const pending =
    ready &&
    activeCall &&
    requested === "tutor" &&
    waiting === store.snapshot().token;
  useEffect(() => {
    if (!pending) return;
    const timeout = window.setTimeout(() => {
      waitForReply(undefined);
      store.notice("Vox hasn’t replied yet. Check your call or try again.");
    }, 45000);
    return () => window.clearTimeout(timeout);
  }, [pending, waiting, store]);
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
  useEffect(() => {
    if (mode === "off") return;
    let active = true;
    let sent = "";
    let sentRevision = -1;
    let applying = false;
    let lastStep = store.mark?.ended ? store.mark.id : undefined;
    let unsubscribe: (() => void) | undefined;
    let remove: (() => void) | undefined;
    function failed(error: unknown) {
      if (!active) return;
      store.notice(String(error));
      choose("off");
    }
    function sendCheck(check?: Check) {
      const { token, revision } = store.snapshot();
      const send = queue.current.then(async () => {
        const now = store.snapshot();
        if (
          !active ||
          now.token !== token ||
          now.revision !== revision ||
          (check && (now.writing || watch.snapshot() !== "checking"))
        )
          return;
        await transport.send({
          ...store.context(),
          ...(watch.snapshot() === "off" && { user_ink: undefined }),
          tutor,
          ...(call && { sheet_session: store.voiceKey, keep_lesson: true }),
          ...(check && { watch: check }),
        });
      });
      queue.current = send.catch(() => {});
      return send;
    }
    function sync() {
      watch.sync(sendCheck);
      const { token, revision } = store.snapshot();
      if (!active || (sent === token && sentRevision === revision)) return;
      if (sent && sent !== token && tutor && !applying) {
        setStatus("ready");
        lastStep = undefined;
        resetWriting();
      }
      const context = {
        ...store.context(),
        ...(watch.snapshot() === "off" && { user_ink: undefined }),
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
          const handoff = store.handoff;
          if (handoff) waitForReply(context.token);
          await transport.send(handoff ? { ...context, handoff } : context);
          if (store.handoff === handoff) store.handoff = undefined;
          if (active) setReady(true);
        })
        .catch(failed);
    }
    void transport
      .listen((packet) => {
        if (packet.type === "blueprint_review") {
          if (active) watch.receive(packet);
          return;
        }
        if (packet.type === "blueprint_transcript") {
          if (
            active &&
            packet.sheet_session === store.voiceKey &&
            packet.token === store.snapshot().token
          ) {
            waitForReply(packet.token);
            store.record("user", packet.text);
          }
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
            if (packet.done && !packet.interrupted && packet.id === lastStep) {
              lastStep = undefined;
              store.finishScene(packet.id);
            }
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
        if (!active || typeof packet.reply !== "string") return;
        const batchData = packet.blueprint;
        if (
          batchData &&
          typeof batchData === "object" &&
          "token" in batchData &&
          batchData.token !== store.snapshot().token
        )
          return;
        waitForReply(undefined);
        applying = true;
        try {
          if (!packet.tutor) {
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
              lastStep = packet.tutor === "done" ? id : undefined;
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
        watch.begin();
        sync();
      })
      .catch(failed);
    return () => {
      active = false;
      watch.close();
      unsubscribe?.();
      remove?.();
      queue.current = queue.current
        .then(() => transport.send(null))
        .catch(() => {});
      store.invalidate();
    };
  }, [mode, tutor, store, transport, queue, call, watch]);
  // A new call must always opt in again.
  const [lastCall, remember] = useState(activeCall);
  if (lastCall !== activeCall) {
    remember(activeCall);
    waitForReply(undefined);
    choose(activeCall ? "tutor" : "off");
    setStatus(activeCall && store.mark ? "paused" : "ready");
    resetWriting();
    setReady(false);
  }
  function say(text: string) {
    if (!ready || !tutor) return;
    const token = store.snapshot().token;
    if (text !== "Pause") waitForReply(token);
    queue.current = queue.current
      .then(async () => {
        if (token !== store.snapshot().token) return;
        await transport.say(text);
      })
      .catch(() => {
        if (store.snapshot().token !== token) return;
        waitForReply(undefined);
        store.notice("Couldn’t send the question. Check your call.");
      });
  }
  const controls = activeCall && (
    <>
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
    pending,
    watch,
    tutor,
    ready,
    say,
    status,
    ink: tutor ? ink : frozenInk(store.mark),
    lesson,
  };
}

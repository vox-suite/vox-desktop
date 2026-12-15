import { SpeechModelDialog } from "./speech-model-dialog";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Mic, Square, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { meetingRecording } from "@/features/meetings/api";
import type { RecordingSession } from "@/features/meetings/recording";
import type { RecapReady } from "@/features/meetings/types";
import { platform } from "@/platform";

function useRecordingStatus(session: RecordingSession) {
  useEffect(() => {
    const poll = () => void session.poll();
    poll();
    const timer = setInterval(poll, 1000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [session]);
}

export function MeetingRecordingUpdates({
  accountId,
  onOpenMeeting,
  showActiveCapture = true,
}: {
  accountId: string;
  showActiveCapture?: boolean;
  onOpenMeeting?: (id: string) => void;
}) {
  const session = meetingRecording(accountId);
  return session ? (
    <BackgroundUpdates
      key={accountId}
      session={session}
      accountId={accountId}
      onOpenMeeting={onOpenMeeting}
      showActiveCapture={showActiveCapture}
    />
  ) : null;
}

function BackgroundUpdates({
  session,
  accountId,
  onOpenMeeting,
  showActiveCapture,
}: {
  session: RecordingSession;
  showActiveCapture: boolean;
  accountId: string;
  onOpenMeeting?: (id: string) => void;
}) {
  useRecordingStatus(session);
  const { status, observedMs, busy, error } = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
  );
  const [ready, setReady] = useState<RecapReady>();
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void platform()
      .meetings?.onRecapReady?.((recap) => {
        if (active && recap.accountId === accountId) setReady(recap);
      })
      .then((remove) => {
        if (active) unsubscribe = remove;
        else remove();
      })
      .catch(() => {});
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [accountId]);

  const recording = status.phase === "recording" || status.phase === "stopping";
  return (
    <>
      {recording && showActiveCapture && (
        <section
          aria-label="Active meeting recording"
          className="no-drag flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-4 py-2 text-xs"
        >
          <span className="size-2 rounded-full bg-destructive" aria-hidden />
          <span className="font-medium" role="status">
            {status.phase === "stopping"
              ? "Stopping recording…"
              : "Recording meeting"}
          </span>
          <span className="font-mono tabular-nums" aria-label="Elapsed time">
            {elapsed(status.started_ms, observedMs)}
          </span>
          <span className="text-muted-foreground">
            Mic {signal(status.mic_signal, status.mic_frames)} · Computer audio{" "}
            {signal(status.system_signal, status.system_frames)}
          </span>
          <Button
            className="ml-auto"
            size="xs"
            variant="outline"
            disabled={busy || status.phase === "stopping"}
            onClick={() => void session.stop()}
          >
            <Square aria-hidden /> Stop recording
          </Button>
          {error && (
            <p className="w-full text-destructive" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
      {ready && !recording && onOpenMeeting && (
        <section
          aria-label="Meeting recap ready"
          className="no-drag flex flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-2 text-xs"
        >
          <p className="min-w-0 flex-1 wrap-anywhere" role="status">
            <strong>Recap ready</strong> · {ready.title}
          </p>
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              onOpenMeeting(ready.id);
              setReady(undefined);
            }}
          >
            Open recap
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Dismiss recap alert"
            onClick={() => setReady(undefined)}
          >
            <X aria-hidden />
          </Button>
        </section>
      )}
      {status.phase === "failed" && status.error && (
        <div
          className="border-b border-border bg-surface px-4 py-2 text-xs text-destructive"
          role="alert"
        >
          {status.error}
        </div>
      )}
      <SpeechModelDialog session={session} />
    </>
  );
}

function signal(audible: boolean | null | undefined, frames: number) {
  if (audible === true) return "active";
  if (audible === false) return "quiet";
  return frames > 0 ? "connected" : "waiting";
}

function elapsed(start: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function RecordingControls({
  accountId,
  compact = false,
}: {
  accountId: string;
  compact?: boolean;
}) {
  const session = meetingRecording(accountId);
  return session ? (
    <Controls key={accountId} session={session} compact={compact} />
  ) : null;
}
function Controls({
  session,
  compact,
}: {
  session: RecordingSession;
  compact: boolean;
}) {
  const {
    status,
    observedMs,
    busy,
    error,
    statusUnavailable,
    modelReady,
    model,
  } = useSyncExternalStore(session.subscribe, session.snapshot);
  const [open, setOpen] = useState(false),
    [title, setTitle] = useState("");
  const [cloud, setCloud] = useState(false);
  useRecordingStatus(session);
  const recording = status.phase === "recording" || status.phase === "stopping";
  const processing = status.phase === "transcribing";
  const active = recording || processing;
  const clock = elapsed(status.started_ms, observedMs);
  function openRecording() {
    setTitle("");
    setCloud(false);
    setOpen(true);
  }

  return (
    <>
      {compact && (
        <section
          aria-label="Meeting recording status"
          className="flex min-w-0 flex-col gap-1"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <span
                aria-hidden
                className={
                  recording
                    ? "size-2 shrink-0 rounded-full bg-destructive"
                    : "size-2 shrink-0 rounded-full border border-muted-foreground"
                }
              />
              <span
                role="status"
                className={
                  recording ? "font-medium text-foreground" : undefined
                }
              >
                {statusUnavailable
                  ? "Recording status unavailable"
                  : status.phase === "stopping"
                    ? "Stopping recording…"
                    : recording
                      ? "Recording"
                      : processing
                        ? "Transcribing"
                        : observedMs
                          ? "Not recording"
                          : "Checking recorder…"}
              </span>
              {recording && (
                <span
                  aria-label="Elapsed time"
                  className="font-mono tabular-nums text-foreground"
                >
                  {clock}
                </span>
              )}
            </span>
            {recording ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || status.phase === "stopping"}
                onClick={() => void session.stop()}
              >
                <Square aria-hidden /> Stop recording
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={
                  busy || statusUnavailable || !observedMs
                }
                onClick={openRecording}
              >
                <Mic aria-hidden /> Record meeting
              </Button>
            )}
          </div>
          {recording && (
            <p className="text-xs text-muted-foreground">
              Mic {signal(status.mic_signal, status.mic_frames)} · Computer
              audio {signal(status.system_signal, status.system_frames)}
            </p>
          )}
          {recording && error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
      {!compact && (
        <section
          aria-label="Meeting recording"
          className="no-drag flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2 text-xs"
        >
          <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-1 sm:basis-auto">
            {active ? (
              <span
                className="size-2 shrink-0 rounded-full bg-destructive"
                aria-hidden="true"
              />
            ) : (
              <Mic
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <span role="status">
              {recording
                ? `${status.phase === "stopping" ? "Stopping…" : status.mic_frames && status.system_frames ? "Recording locally" : "Starting local recording…"} · ${clock}`
                : processing
                  ? status.cloud_transcription
                    ? "Transcribing with Gemini…"
                    : "Transcribing on this computer…"
                  : status.phase === "ready"
                    ? "Transcript saved locally"
                    : status.phase === "captured"
                      ? "Recording saved locally"
                      : status.phase === "failed"
                        ? "Local audio operation needs attention"
                        : "Meeting recorder"}
            </span>
          </div>
          {recording && (
            <span className="text-muted-foreground">
              Mic {(status.mic_frames / 16000).toFixed(0)}s · Computer{" "}
              {(status.system_frames / 16000).toFixed(0)}s
            </span>
          )}
          {!active && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => session.openSetup()}
            >
              {model &&
              ["checking", "downloading", "verifying", "cancelling"].includes(
                model.phase,
              )
                ? "Speech setup in progress"
                : modelReady
                  ? "Speech settings"
                  : "Set up local speech"}
            </Button>
          )}
          {active && (
            <Button
              size="sm"
              variant="destructive"
              disabled={busy || status.phase === "stopping"}
              onClick={() => void session.stop()}
            >
              <Square className="size-3" aria-hidden="true" />
              {processing ? "Cancel transcription" : "Stop recording"}
            </Button>
          )}
          {!recording && (
            <Button size="sm" disabled={busy} onClick={openRecording}>
              <Mic className="size-3.5" aria-hidden="true" />
              Record meeting
            </Button>
          )}
          {(error || status.error) && (
            <p role="alert" className="w-full break-words text-destructive">
              {error || status.error}
            </p>
          )}
          {processing && (
            <Loader2
              className="size-3.5 animate-spin motion-reduce:animate-none"
              aria-label="Transcription in progress"
            />
          )}
        </section>
      )}
      {!compact && <SpeechModelDialog session={session} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record this meeting</DialogTitle>
            <DialogDescription>
              Vox records your default microphone and computer output, including
              other apps and notifications. Let participants know before
              recording.
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Maximum two hours. With on-device transcription, audio stays on this
            computer. Vox saves the finished transcript to your account.
          </p>
          <Input
            aria-label="Recording title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder={cloud ? "Meeting title (optional)" : "Meeting title"}
          />
          <label className="flex items-start gap-2 rounded-md border border-border p-3">
            <input
              type="checkbox"
              checked={cloud}
              onChange={(event) => setCloud(event.target.checked)}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">
                Prepare a recap after the call
              </span>
              <span className="block text-xs text-muted-foreground">
                Gemini transcribes audio during the call, writes Hindi in Roman
                Hinglish and translates other languages into English. Vox highlights
                decisions, open questions and blockers in the recap, suggests
                tasks for your commitments and fills in a blank title.
              </span>
            </span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy || (!cloud && !title.trim())}
              onClick={() => {
                void session.start(title.trim(), cloud).then((started) => {
                  if (started) setOpen(false);
                });
              }}
            >
              {cloud ? "Start recording with recap" : "Start local recording"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
export function TranscribeRecording({
  accountId,
  id,
  available,
  cloud = false,
}: {
  accountId: string;
  id: string;
  available: boolean;
  cloud?: boolean;
}) {
  const session = meetingRecording(accountId);
  return session && available ? (
    <Transcribe session={session} id={id} cloud={cloud} />
  ) : null;
}
function Transcribe({
  session,
  id,
  cloud,
}: {
  session: RecordingSession;
  id: string;
  cloud: boolean;
}) {
  const { status, busy, modelReady, error } = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
  );
  const active = ["recording", "stopping", "transcribing"].includes(
    status.phase,
  );
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-xs">
      <span className="flex-1 text-muted-foreground">
        {cloud
          ? "Retry sends unfinished audio segments to Gemini through Vox."
          : "Speech recognition runs on this computer."}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={busy || active}
        onClick={() =>
          cloud || modelReady
            ? void session.transcribe(id)
            : session.openSetup()
        }
      >
        {cloud
          ? "Retry transcription"
          : modelReady
            ? "Transcribe local audio"
            : "Set up local speech"}
      </Button>
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

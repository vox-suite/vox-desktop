import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  Mic,
  Monitor,
  CircleAlert,
  Download,
  Info,
  Loader2,
  Pencil,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { platform } from "@/platform";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import type {
  MeetingLibrary,
  MeetingLibraryState,
} from "@/features/meetings/controller";
import {
  indexMeetingEvidence,
  meetingCommitments,
  type EvidenceTurn,
} from "@/features/meetings/recap";
import { MeetingEvidence, MeetingSummary } from "./meeting-summary";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { TranscribeRecording } from "./recording-controls";
import { MeetingConversation } from "./meeting-conversation";
import { conversationTurns } from "./conversation-turns";
import { MeetingTranscript } from "./meeting-transcript";
import { meetingProgress } from "@/features/meetings/progress";

export function MeetingDetail({
  library,
  state,
  timezone,
  accountId,
}: {
  library: MeetingLibrary;
  state: MeetingLibraryState;
  timezone: string;
  accountId: string;
}) {
  const meeting = state.detail!;
  const rename = platform().meetings?.rename;
  const renameSpeaker = platform().meetings?.renameSpeaker;
  const [renameOpen, setRenameOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState("");
  const pending = state.pending.find((item) => item.id === meeting.id);
  const processing = pending?.processing;
  const delayed =
    processing === "failed" || processing === "retrying_transcription";
  const waiting =
    delayed ||
    processing === "transcribing" ||
    processing === "queued_transcription" ||
    processing === "awaiting_transcription";
  const [activeTab, setActiveTab] = useState(() =>
    state.referenceMs !== undefined ||
    (!meeting.analysis &&
      !meeting.auto_summary &&
      meeting.tracks.some((track) => track.segments.length))
      ? "transcript"
      : "summary",
  );
  const [segment, setSegment] = useState<string | undefined>(() =>
    state.referenceMs === undefined
      ? undefined
      : meeting.tracks
          .flatMap((track) => track.segments)
          .find((turn) => turn.start_ms === state.referenceMs)?.id,
  );
  const [evidence, setEvidence] = useState<EvidenceTurn>();
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const evidenceOpener = useRef<HTMLButtonElement>(null);
  const [jump, setJump] = useState(0);
  const jumpToTranscript = useRef(false);
  const turns = useMemo(
    () => conversationTurns(meeting.tracks),
    [meeting.tracks],
  );
  const hasTranscript = turns.length > 0;
  function jumpToTurn(id: string) {
    setSegment(id);
    setJump((value) => value + 1);
    setActiveTab("transcript");
  }
  const recapReady = !waiting && !!meeting.analysis && !meeting.analysis.stale;
  const progress = meetingProgress(meeting, processing, hasTranscript);
  const progressLabel = progress?.label;
  useEffect(() => {
    if (!progressLabel) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void library.refresh();
      void library.reloadSelected();
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [library, progressLabel]);
  const hasWarning = ["interrupted", "partial", "failed"].includes(
    meeting.state,
  );
  const evidenceIndex = useMemo(
    () => indexMeetingEvidence(meeting.tracks),
    [meeting.tracks],
  );
  const commitments = meetingCommitments(meeting, timezone);
  const recordedMs = Math.max(meeting.mic_frames, meeting.system_frames) / 16;
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });

  function openEvidence(turn: EvidenceTurn, opener: HTMLButtonElement) {
    evidenceOpener.current = opener;
    setEvidence(turn);
    setEvidenceOpen(true);
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={setActiveTab}
      className="flex min-h-0 flex-1 flex-col gap-0"
    >
      <div className="meeting-detail-workspace">
        <div className="meeting-detail-document">
          <header className="vox-glass-header border-b border-border">
            <div className="meeting-reading-column meeting-document-top">
              <div className="meeting-document-heading">
                <Button
                  className="meeting-back"
                  variant="ghost"
                  size="icon"
                  aria-label="Back to meetings"
                  onClick={() => library.deselect()}
                >
                  <ArrowLeft aria-hidden />
                </Button>
                <div className="meeting-title-block min-w-0">
                  <h2 className="meeting-document-title font-heading wrap-anywhere">
                    {meeting.title}
                  </h2>
                  <div className="meeting-document-meta">
                    <time
                      className="inline-flex items-center gap-1.5"
                      dateTime={new Date(meeting.created_ms).toISOString()}
                    >
                      <CalendarDays aria-hidden className="size-3.5" />
                      {date.format(meeting.created_ms)}
                    </time>
                    {meeting.state === "recording" && (
                      <span className="meeting-live">Recording</span>
                    )}
                  </div>
                </div>
                <div className="meeting-document-actions">
                  {rename && hasTranscript && !processing && (
                    <Dialog
                      open={renameOpen}
                      onOpenChange={(open) => {
                        if (renaming) return;
                        if (open) {
                          setTitle(meeting.title);
                          setRenameError("");
                        }
                        setRenameOpen(open);
                      }}
                    >
                      <DialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Rename meeting"
                        >
                          <Pencil aria-hidden />
                        </Button>
                      </DialogTrigger>
                      <DialogContent showCloseButton={!renaming}>
                        <DialogHeader>
                          <DialogTitle>Rename meeting</DialogTitle>
                          <DialogDescription>
                            The new title appears in your meeting library.
                          </DialogDescription>
                        </DialogHeader>
                        <form
                          className="space-y-4"
                          onSubmit={async (event) => {
                            event.preventDefault();
                            const next = title.trim();
                            if (!next || renaming) return;
                            setRenaming(true);
                            setRenameError("");
                            try {
                              await rename(accountId, meeting.id, next);
                              setRenameOpen(false);
                              void library.reloadSelected();
                              void library.refresh();
                            } catch {
                              setRenameError(
                                "Couldn’t rename this meeting. Try again.",
                              );
                            } finally {
                              setRenaming(false);
                            }
                          }}
                        >
                          <Input
                            aria-label="Meeting title"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            required
                            maxLength={200}
                            disabled={renaming}
                          />
                          {renameError && (
                            <p
                              role="alert"
                              className="text-sm text-destructive"
                            >
                              {renameError}
                            </p>
                          )}
                          <DialogFooter
                            variant="compact"
                            className="justify-end pt-3"
                          >
                            <Button
                              variant="ghost"
                              type="button"
                              onClick={() => setRenameOpen(false)}
                              disabled={renaming}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="submit"
                              disabled={renaming || !title.trim()}
                            >
                              {renaming ? "Saving…" : "Save title"}
                            </Button>
                          </DialogFooter>
                        </form>
                      </DialogContent>
                    </Dialog>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Export"
                    aria-busy={state.busy === "export"}
                    title={state.busy === "export" ? "Exporting…" : "Export"}
                    disabled={
                      !!state.busy ||
                      meeting.state === "recording" ||
                      processing === "transcribing"
                    }
                    onClick={() => void library.exportText()}
                  >
                    {state.busy === "export" ? (
                      <Loader2
                        aria-hidden
                        className="motion-safe:animate-spin"
                      />
                    ) : (
                      <Download aria-hidden />
                    )}
                  </Button>
                </div>
              </div>
              {state.detailError && (
                <Alert variant="destructive" className="mt-3">
                  <CircleAlert aria-hidden />
                  <AlertDescription>
                    Couldn’t export this meeting. Try Export again.
                  </AlertDescription>
                </Alert>
              )}
              {progress && !delayed && (
                <p
                  role="status"
                  className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"
                >
                  {progress.active ? (
                    <Loader2
                      aria-hidden
                      className="size-3.5 shrink-0 motion-safe:animate-spin"
                    />
                  ) : (
                    <Info aria-hidden className="size-3.5 shrink-0" />
                  )}
                  {progress.label}
                </p>
              )}
              {meeting.state !== "recording" &&
                (delayed || processing === "awaiting_transcription") && (
                  <TranscribeRecording
                    accountId={accountId}
                    id={meeting.id}
                    available={
                      !!meeting.audio_available &&
                      !meeting.audio_cleanup_pending
                    }
                    cloud={pending?.cloud_transcription}
                    retryAt={pending?.transcription_retry_ms}
                    processing={processing}
                  />
                )}
              {hasWarning && !delayed && (
                <Alert className="mt-4" role="status">
                  <Info aria-hidden />
                  <AlertDescription>
                    {meeting.state === "interrupted"
                      ? "Recording was interrupted. The transcript and any recap cover the audio Vox recovered."
                      : "This recording may have gaps. The transcript covers the audio Vox could process."}
                  </AlertDescription>
                </Alert>
              )}
              {hasTranscript && (
                <MeetingConversation
                  turns={turns}
                  duration={recordedMs}
                  selected={segment}
                  onJump={jumpToTurn}
                />
              )}
              <TabsList
                variant="line"
                aria-label="Meeting content"
                className="meeting-view-switch"
              >
                <TabsTrigger value="summary" className="px-2.5">
                  Recap
                </TabsTrigger>
                <TabsTrigger value="transcript" className="px-2.5">
                  Transcript
                </TabsTrigger>
              </TabsList>
            </div>
          </header>
          <TabsContent value="summary">
            <div className="meeting-reading-column py-5">
              <MeetingSummary meeting={meeting} waiting={waiting} />
            </div>
          </TabsContent>
          <TabsContent value="transcript">
            <div className="meeting-reading-column py-5">
              <MeetingTranscript
                delayed={delayed}
                turns={turns}
                key={meeting.id + ":" + jump}
                renameSpeaker={
                  renameSpeaker &&
                  !pending &&
                  !meeting.audio_available &&
                  !meeting.audio_cleanup_pending &&
                  meeting.state !== "recording"
                    ? async (edit) => {
                        await renameSpeaker(accountId, meeting.id, edit);
                        await library.reloadSelected();
                        void library.refresh();
                      }
                    : undefined
                }
                meeting={meeting}
                segmentId={segment}
              />
            </div>
          </TabsContent>
        </div>
        <aside className="meeting-detail-context" aria-label="Meeting context">
          <section
            className="meeting-context-panel"
            aria-labelledby="meeting-details-title"
          >
            <h3 id="meeting-details-title">Meeting details</h3>
            <dl className="meeting-context-facts">
              <div>
                <dt>
                  <Clock3 aria-hidden />
                  Recorded duration
                </dt>
                <dd className="meeting-duration">
                  {recordedMs > 0
                    ? formatTranscriptTime(recordedMs)
                    : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt>Audio sources</dt>
                <dd className="meeting-audio-sources">
                  {(["mic", "system"] as const).map((source) => {
                    const count = turns.filter(
                      (turn) => turn.source === source,
                    ).length;
                    const mic = source === "mic";
                    if (
                      !(mic ? meeting.mic_frames : meeting.system_frames) &&
                      !meeting.tracks.some((track) => track.source === source)
                    )
                      return null;
                    return (
                      <div key={source} data-source={source}>
                        {mic ? <Mic aria-hidden /> : <Monitor aria-hidden />}
                        {mic ? "Microphone" : "Computer audio"}
                        {count > 0 && (
                          <span>
                            {count} {count === 1 ? "turn" : "turns"}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {!meeting.mic_frames &&
                    !meeting.system_frames &&
                    !meeting.tracks.length &&
                    "Unavailable"}
                </dd>
              </div>
            </dl>
          </section>
          <section
            className="meeting-context-panel"
            aria-labelledby="meeting-commitments-title"
          >
            <h3 id="meeting-commitments-title">Your commitments</h3>
            {commitments.length > 0 ? (
              <ul className="meeting-context-commitments">
                {commitments.map((item, index) => (
                  <li key={index}>
                    <p className="whitespace-pre-wrap wrap-anywhere">
                      {item.text}
                    </p>
                    <MeetingEvidence
                      evidence={evidenceIndex}
                      ids={item.evidence_ids}
                      onEvidence={openEvidence}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {recapReady
                  ? "No commitments found."
                  : "Commitments appear when the recap is ready."}
              </p>
            )}
          </section>
        </aside>
      </div>
      <Sheet open={evidenceOpen} onOpenChange={setEvidenceOpen}>
        <SheetContent
          className="w-full sm:max-w-md"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (jumpToTranscript.current) {
              jumpToTranscript.current = false;
              if (evidence) jumpToTurn(evidence.id);
            } else {
              evidenceOpener.current?.focus();
            }
          }}
        >
          <SheetHeader className="pr-12">
            <SheetTitle>Transcript evidence</SheetTitle>
            {evidence && (
              <SheetDescription>
                {evidence.source === "mic"
                  ? "Your microphone"
                  : "Computer audio"}{" "}
                · {formatTranscriptTime(evidence.start_ms)}
              </SheetDescription>
            )}
          </SheetHeader>
          <div className="min-h-0 overflow-auto px-4">
            <blockquote className="select-text wrap-anywhere border-l-2 border-primary pl-3 leading-relaxed">
              {evidence?.text}
            </blockquote>
          </div>
          <div className="px-4 pb-4">
            <Button
              onClick={() => {
                jumpToTranscript.current = true;
                setEvidenceOpen(false);
              }}
            >
              Open transcript
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </Tabs>
  );
}

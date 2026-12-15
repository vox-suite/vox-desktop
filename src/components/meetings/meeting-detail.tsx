import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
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
import { MeetingTranscript } from "./meeting-transcript";
import type {
  Meeting,
  MeetingSummary as MeetingListItem,
} from "@/features/meetings/types";

function meetingProgress(
  meeting: Meeting,
  processing: MeetingListItem["processing"],
  hasTranscript: boolean,
) {
  if (meeting.state === "recording") return null;
  if (processing === "retrying_transcription")
    return {
      label:
        "Audio saved on this Mac. Vox will retry transcription automatically.",
      active: false,
    };
  if (processing === "transcribing")
    return {
      label: hasTranscript ? "Updating transcript…" : "Transcribing recording…",
      active: true,
    };
  if (processing === "queued_transcription")
    return { label: "Transcript queued", active: false };
  if (
    (!meeting.analysis || meeting.analysis.stale) &&
    meeting.auto_summary === "retrying"
  ) {
    return { label: "Recap delayed. Vox will retry.", active: false };
  }
  if (
    processing === "preparing_recap" ||
    ((!meeting.analysis || meeting.analysis.stale) &&
      hasTranscript &&
      meeting.auto_summary === "pending")
  ) {
    return { label: "Preparing recap…", active: true };
  }
  if (processing === "saving")
    return {
      label: hasTranscript
        ? "Transcript ready. Saving meeting…"
        : "Saving meeting…",
      active: true,
    };
  return null;
}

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
  const [renameOpen, setRenameOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState("");
  const pending = state.pending.find((item) => item.id === meeting.id);
  const processing = pending?.processing;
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
  const hasTranscript = meeting.tracks.some(
    (track) => track.segments.length > 0,
  );
  const recapReady = !!meeting.analysis && !meeting.analysis.stale;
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
          <header className="border-b border-border">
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
                    <time dateTime={new Date(meeting.created_ms).toISOString()}>
                      {new Date(meeting.created_ms).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: timezone,
                      })}
                    </time>
                    {recapReady && (
                      <span className="meeting-ready">
                        <Check className="size-3" aria-hidden /> Recap ready
                      </span>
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
                    variant="outline"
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
                    {state.busy === "export" ? "Exporting…" : "Export"}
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
              {progress && (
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
              {processing === "failed" && (
                <Alert variant="destructive" className="mt-4">
                  <CircleAlert aria-hidden />
                  <AlertDescription>
                    {meeting.audio_available
                      ? "Transcription stopped. The captured audio is still on this computer."
                      : "This recording couldn’t be processed."}
                  </AlertDescription>
                </Alert>
              )}
              {meeting.audio_available &&
                !meeting.audio_cleanup_pending &&
                meeting.state !== "recording" &&
                (processing === "failed" ||
                  processing === "retrying_transcription" ||
                  processing === "awaiting_transcription") && (
                  <TranscribeRecording
                    accountId={accountId}
                    id={meeting.id}
                    available
                    cloud={pending?.cloud_transcription}
                  />
                )}
              {hasWarning && (
                <Alert className="mt-4" role="status">
                  <Info aria-hidden />
                  <AlertDescription>
                    {meeting.state === "interrupted"
                      ? "Recording was interrupted. The transcript and any recap cover the audio Vox recovered."
                      : "This recording may have gaps. The transcript covers the audio Vox could process."}
                  </AlertDescription>
                </Alert>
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
              <MeetingSummary meeting={meeting} />
            </div>
          </TabsContent>
          <TabsContent value="transcript">
            <div className="meeting-reading-column py-5">
              <MeetingTranscript
                key={jump}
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
                <dt>Recorded duration</dt>
                <dd>
                  {recordedMs > 0
                    ? formatTranscriptTime(recordedMs)
                    : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt>Started</dt>
                <dd>
                  <time dateTime={new Date(meeting.created_ms).toISOString()}>
                    {date.format(meeting.created_ms)}
                  </time>
                </dd>
              </div>
              <div>
                <dt>Audio sources</dt>
                <dd>
                  {[
                    meeting.mic_frames > 0 ||
                    meeting.tracks.some((track) => track.source === "mic")
                      ? "Microphone"
                      : "",
                    meeting.system_frames > 0 ||
                    meeting.tracks.some((track) => track.source === "system")
                      ? "Computer audio"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Unavailable"}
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
              setSegment(evidence?.id);
              setJump((current) => current + 1);
              setActiveTab("transcript");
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

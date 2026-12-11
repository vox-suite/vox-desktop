import { AskAboutMeeting } from "./ask-about-meeting";
import { MeetingSummary } from "./meeting-summary";
import { TranscribeRecording } from "./recording-controls";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Download,
  FileUp,
  Trash2,
  RefreshCw,
  MoreHorizontal,
  NotebookPen,
  MessageCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { platform } from "@/platform";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import type {
  MeetingLibrary,
  MeetingLibraryState,
} from "@/features/meetings/controller";
import { MeetingTranscript } from "./meeting-transcript";
export function MeetingDetail({
  accountId,
  library,
  state,
  timezone,
  subjectName,
}: {
  accountId: string;
  library: MeetingLibrary;
  state: MeetingLibraryState;
  timezone: string;
  subjectName?: string | null;
}) {
  const meeting = state.detail!;
  const [deleting, setDeleting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  useEffect(() => {
    const save = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "s") {
        event.preventDefault();
        void library.save();
      }
    };
    window.addEventListener("keydown", save);
    return () => window.removeEventListener("keydown", save);
  }, [library]);
  const locked = !!state.busy || state.saving;
  const activeRecording = meeting.state === "recording";
  const beginImport = () => {
    if (meeting.tracks.length) setImporting(true);
    else void library.importTranscript();
  };
  return (
    <>
      <header className="meeting-detail-header">
        <div className="flex min-w-0 items-start gap-2">
          <Button
            className="meeting-back"
            variant="ghost"
            size="icon"
            aria-label="Back to meetings"
            onClick={() => library.deselect()}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <div className="min-w-0">
            <h2 className="meeting-document-title select-text break-words">
              {meeting.title}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              <time dateTime={new Date(meeting.created_ms).toISOString()}>
                {new Date(meeting.created_ms).toLocaleString(undefined, {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                  timeZone: timezone,
                })}
              </time>
            </p>
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Meeting actions"
              className="shrink-0"
            >
              <MoreHorizontal aria-hidden="true" />
              {state.dirty && (
                <span
                  className="absolute size-2 translate-x-2 -translate-y-2 rounded-full bg-foreground"
                  aria-label="Unsaved notes"
                />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {platform().meetings?.ask && (
              <DropdownMenuItem onSelect={() => setAskOpen(true)}>
                <MessageCircle />
                Ask your agent
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => setNotesOpen(true)}>
              <NotebookPen />
              Your notes
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={locked || state.dirty}
              onSelect={() => void library.exportText()}
            >
              <Download />
              Export Markdown
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={locked || activeRecording}
              onSelect={beginImport}
            >
              <FileUp />
              Import transcript
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={locked}
              onSelect={() => void library.select(meeting.id)}
            >
              <RefreshCw />
              Reload meeting
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={locked || activeRecording}
              onSelect={() => setDeleting(true)}
            >
              <Trash2 />
              Delete meeting
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {state.detailError && (
        <p role="alert" className="mx-6 mb-3 text-sm text-destructive">
          {state.detailError}
        </p>
      )}
      {(meeting.state === "interrupted" ||
        meeting.state === "partial" ||
        meeting.state === "failed") && (
        <p className="meeting-recording-notice">
          {meeting.state === "interrupted"
            ? meeting.audio_available
              ? "This recording was interrupted. Check interrupted recordings to recover available audio."
              : "This recording was interrupted. Its saved transcript may be incomplete."
            : meeting.state === "partial"
              ? "This recording has gaps or audio warnings. The transcript may be incomplete."
              : "The recording did not finish. Saved notes are still available."}
        </p>
      )}
      <Tabs
        defaultValue={
          meeting.analysis || !meeting.tracks.length ? "summary" : "transcript"
        }
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="meeting-detail-toolbar">
          <TabsList variant="line">
            <TabsTrigger value="summary">Summary</TabsTrigger>
            <TabsTrigger value="transcript">Transcript</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="summary" className="meeting-tab-body">
          <MeetingSummary
            meeting={meeting}
            library={library}
            busy={locked}
            timezone={timezone}
            subjectName={subjectName}
          />
        </TabsContent>
        <TabsContent value="transcript" className="meeting-tab-body min-h-0">
          <div className="flex h-full min-h-0 flex-col">
            {meeting.audio_cleanup_pending ? (
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-xs">
                <p className="flex-1" role="status">
                  Transcript saved. Temporary audio cleanup needs a retry.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={locked}
                  onClick={() => void library.cleanupAudio()}
                >
                  Retry audio cleanup
                </Button>
              </div>
            ) : null}
            <TranscribeRecording
              accountId={accountId}
              id={meeting.id}
              available={
                !activeRecording &&
                meeting.audio_available &&
                !meeting.audio_cleanup_pending &&
                (meeting.mic_frames > 0 || meeting.system_frames > 0)
              }
            />
            <MeetingTranscript
              meeting={meeting}
              onImport={beginImport}
              importing={locked || activeRecording}
            />
          </div>
        </TabsContent>
      </Tabs>
      <Dialog open={askOpen} onOpenChange={setAskOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ask about this meeting</DialogTitle>
          </DialogHeader>
          <AskAboutMeeting key={accountId + meeting.id} meeting={meeting} />
        </DialogContent>
      </Dialog>
      <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Your notes</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <div className="mb-3 flex items-center justify-between gap-2">
              <label
                htmlFor={`meeting-notes-${meeting.id}`}
                className="text-sm font-medium"
              >
                Your notes
              </label>
              <Button
                size="sm"
                disabled={!state.dirty || locked}
                onClick={() => void library.save()}
              >
                {state.saving ? "Saving…" : "Save notes"}
              </Button>
            </div>
            <textarea
              id={`meeting-notes-${meeting.id}`}
              value={state.draft}
              onChange={(event) => library.edit(event.target.value)}
              className="meeting-notes-input select-text"
              placeholder="What mattered in this conversation?"
              aria-describedby="meeting-note-state"
            />
            <p
              id="meeting-note-state"
              className="mt-2 text-xs text-muted-foreground"
            >
              {state.dirty
                ? "Unsaved changes. Your draft is kept while you switch meetings."
                : "Notes are saved on this computer."}
            </p>
            {state.saveError && !state.conflict && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {state.saveError} Your draft is still here.
              </p>
            )}
            {state.conflict && (
              <section
                className="meeting-conflict"
                aria-label="Review note conflict"
              >
                <h3 className="text-sm font-medium">
                  This meeting changed before your notes were saved.
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Your draft is kept above. Review the saved notes before
                  choosing which copy to keep.
                </p>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm select-text">
                  {state.conflict.notes || "The saved notes are empty."}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => library.useSavedNotes()}
                  >
                    Use saved notes
                  </Button>
                  <Button
                    size="sm"
                    disabled={state.saving}
                    onClick={() => void library.keepMyDraft()}
                  >
                    Save my draft instead
                  </Button>
                </div>
              </section>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this meeting?</DialogTitle>
            <DialogDescription>
              This removes {meeting.title}, its transcript, notes, and any
              recording files stored with it on this computer. This cannot be
              undone. Tasks already added to Timeline remain there.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              Keep meeting
            </Button>
            <Button
              variant="destructive"
              disabled={locked}
              onClick={() => {
                setDeleting(false);
                void library.remove();
              }}
            >
              Delete meeting
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={importing} onOpenChange={setImporting}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Import another transcript?</DialogTitle>
            <DialogDescription>
              The imported file replaces the transcript for its matching audio
              source. Your written notes are kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setImporting(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setImporting(false);
                void library.importTranscript();
              }}
            >
              Choose transcript
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

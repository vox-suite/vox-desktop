import { ArrowLeft, CircleAlert, Download, Info, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import type {
  MeetingLibrary,
  MeetingLibraryState,
} from "@/features/meetings/controller";
import { MeetingSummary } from "./meeting-summary";
import { MeetingTranscript } from "./meeting-transcript";

export function MeetingDetail({
  library,
  state,
  timezone,
  subjectName,
}: {
  library: MeetingLibrary;
  state: MeetingLibraryState;
  timezone: string;
  subjectName?: string | null;
}) {
  const meeting = state.detail!;
  const processing = state.pending.find(
    (item) => item.id === meeting.id,
  )?.processing;
  const myName = subjectName?.trim() || "Your microphone";
  const hasWarning = ["interrupted", "partial", "failed"].includes(
    meeting.state,
  );
  return (
    <Tabs defaultValue="summary" className="flex min-h-0 flex-1 flex-col gap-0">
      <header className="meeting-document-header shrink-0 border-b border-border">
        <div className="meeting-reading-column pt-6 sm:pt-8">
          <div className="flex items-start gap-3 sm:gap-4">
            <Button
              className="meeting-back"
              variant="ghost"
              size="icon"
              aria-label="Back to meetings"
              onClick={() => library.deselect()}
            >
              <ArrowLeft aria-hidden />
            </Button>
            <div className="min-w-0 flex-1">
              <h2 className="text-2xl font-semibold wrap-break-word tracking-tight sm:text-3xl">
                {meeting.title}
              </h2>
              <time
                className="mt-2 block font-mono text-xs text-muted-foreground"
                dateTime={new Date(meeting.created_ms).toISOString()}
              >
                {new Date(meeting.created_ms).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: timezone,
                })}
              </time>
            </div>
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
                <Loader2 aria-hidden className="motion-safe:animate-spin" />
              ) : (
                <Download aria-hidden />
              )}
              {state.busy === "export" ? "Exporting…" : "Export"}
            </Button>
          </div>
          {state.detailError && (
            <Alert variant="destructive" className="mt-3">
              <CircleAlert aria-hidden />
              <AlertDescription>
                Couldn’t export this meeting. Try Export again.
              </AlertDescription>
            </Alert>
          )}
          {processing === "transcribing" && (
            <Alert className="mt-4" role="status">
              <Loader2 aria-hidden className="motion-safe:animate-spin" />
              <AlertDescription>
                Transcribing audio on this Mac. The transcript will appear here
                when it’s ready.
              </AlertDescription>
            </Alert>
          )}
          {hasWarning && (
            <Alert className="mt-4" role="status">
              <Info aria-hidden />
              <AlertDescription>
                This recording may have gaps. The transcript only includes audio
                Vox could process.
              </AlertDescription>
            </Alert>
          )}
          <TabsList
            variant="line"
            aria-label="Meeting content"
            className="mt-5 mb-1 gap-4 sm:mt-6"
          >
            <TabsTrigger value="summary" className="px-2">
              Summary
            </TabsTrigger>
            <TabsTrigger value="transcript" className="px-2">
              Transcript
            </TabsTrigger>
          </TabsList>
        </div>
      </header>
      <TabsContent value="summary" className="meeting-tab-body">
        <div className="meeting-reading-column py-6 sm:py-8">
          <MeetingSummary
            meeting={meeting}
            timezone={timezone}
            myName={myName}
          />
        </div>
      </TabsContent>
      <TabsContent value="transcript" className="meeting-tab-body">
        <div className="meeting-reading-column py-6 sm:py-8">
          <MeetingTranscript
            key={meeting.id}
            meeting={meeting}
            myName={myName}
          />
        </div>
      </TabsContent>
    </Tabs>
  );
}

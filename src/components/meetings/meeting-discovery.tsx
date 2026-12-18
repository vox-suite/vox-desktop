import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  askAgent,
  type MeetingReference,
} from "@/components/setup/core-connector-accounts";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";

export function MeetingReferences({
  references,
  onOpen,
  timezone,
}: {
  references: MeetingReference[];
  onOpen: (id: string, at?: number) => void;
  timezone?: string;
}) {
  if (!references.length) return null;
  return (
    <ul aria-label="Meeting references" className="divide-y divide-border">
      {references.map((ref) => (
        <li key={ref.meeting_id + ":" + ref.start_ms}>
          <Button
            variant="ghost"
            type="button"
            className="h-auto w-full justify-between py-2 text-left"
            onClick={() => onOpen(ref.meeting_id, ref.start_ms ?? undefined)}
          >
            <span className="min-w-0">
              <span className="block truncate">{ref.title}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {new Date(ref.created_ms).toLocaleDateString(undefined, {
                  timeZone: timezone,
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                {" · "}
                {ref.projection === "summary" ? "Recap" : "Transcript"}
                {ref.start_ms != null &&
                  " · " + formatTranscriptTime(ref.start_ms)}
              </span>
            </span>
            <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function MeetingDiscovery({
  onOpen,
  timezone,
}: {
  onOpen: (id: string, at?: number) => void;
  timezone: string;
}) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof askAgent>>>();
  const [error, setError] = useState(false);
  async function submit() {
    if (!question.trim() || pending) return;
    setPending(true);
    setResult(undefined);
    setError(false);
    try {
      setResult(await askAgent(question.trim(), undefined, timezone, true));
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="meeting-ask h-9 rounded-full px-4 font-semibold"
        >
          Ask Vox
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Ask about past meetings</DialogTitle>
          <DialogDescription>
            Ask in English or Hinglish. Vox searches the recaps and transcripts
            you’ve shared in Connections.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Textarea
            aria-label="Meeting question"
            maxLength={2000}
            value={question}
            disabled={pending}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="What did we decide about billing last week?"
          />
          <Button
            type="submit"
            size="sm"
            disabled={pending || !question.trim()}
            className="justify-self-end"
          >
            {pending ? "Searching meetings…" : "Ask Vox"}
          </Button>
        </form>
        <div role="status" className="space-y-3 text-sm empty:hidden">
          {error && "Vox couldn’t search your meetings. Try again."}
          {result && (
            <>
              <p className="whitespace-pre-wrap break-words leading-relaxed">
                {result.reply}
              </p>
              <MeetingReferences
                references={result.references}
                timezone={timezone}
                onOpen={(id, at) => {
                  setOpen(false);
                  onOpen(id, at);
                }}
              />
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

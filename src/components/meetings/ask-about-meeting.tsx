import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Meeting, MeetingView } from "@/features/meetings/types";
import { errorMessage } from "@/lib/errors";
import { platform } from "@/platform";

export function AskAboutMeeting({ meeting }: { meeting: Meeting }) {
  const [view, setView] = useState<MeetingView>("summary");
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = platform().meetings?.ask;
  const available =
    view === "summary"
      ? Boolean(meeting.analysis && !meeting.analysis.stale)
      : meeting.tracks.some((track) => track.segments.length > 0);

  if (!ask)
    return (
      <p className="text-sm text-muted-foreground">
        Open this meeting in Vox Desktop to ask your agent.
      </p>
    );

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !available || !question.trim()) return;
        setBusy(true);
        setReply("");
        setError("");
        try {
          setReply(await ask(meeting.id, view, question.trim()));
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-muted-foreground">
        Allow access in Connections → Meetings. Sending a question shares the
        selected content with Vox.
      </p>
      <label className="block text-sm">
        Use
        <select
          className="ml-2 rounded border border-line bg-background p-1"
          value={view}
          disabled={busy}
          onChange={(event) => {
            setView(
              event.target.value === "summary" ? "summary" : "transcript",
            );
            setReply("");
            setError("");
          }}
        >
          <option value="summary">Summary</option>
          <option value="transcript">Transcript</option>
        </select>
      </label>
      {!available && (
        <p className="text-sm">
          {view === "summary"
            ? "Generate a current summary first."
            : "Transcribe this meeting first."}
        </p>
      )}
      <label className="block text-sm">
        Your question
        <textarea
          className="meeting-notes-input mt-1"
          rows={2}
          disabled={busy}
          maxLength={4000}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
      </label>
      <Button
        type="submit"
        size="sm"
        disabled={busy || !available || !question.trim()}
      >
        {busy ? "Asking…" : "Ask"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {reply && (
        <p role="status" className="whitespace-pre-wrap break-words text-sm">
          {reply}
        </p>
      )}
    </form>
  );
}

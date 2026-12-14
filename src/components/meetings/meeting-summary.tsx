import { ArrowUpRight, FileText } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { WorkspaceState } from "@/components/ui/workspace-state";
import type {
  Meeting,
  MeetingSource,
  TranscriptSegment,
} from "@/features/meetings/types";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";

export type EvidenceTurn = TranscriptSegment & { source: MeetingSource };

function summaryState(meeting: Meeting) {
  if (meeting.state === "recording")
    return [
      "Recording in progress",
      meeting.auto_summary
        ? "Vox prepares your recap after transcription."
        : "Open the transcript after transcribing the recording.",
    ];
  if (
    !meeting.auto_summary ||
    meeting.analysis?.stale ||
    meeting.auto_summary === "unavailable"
  )
    return ["No recap available", "Any saved speech is in the Transcript tab."];
  if (meeting.auto_summary === "retrying")
    return ["Recap delayed", "Vox will try again automatically."];
  if (meeting.tracks.some((track) => track.segments.length))
    return ["Preparing your recap", "The transcript is ready to read."];
  if (meeting.audio_available)
    return [
      "Waiting for the transcript",
      "Vox prepares your recap after transcription.",
    ];
  return [
    "No recap available",
    "Vox needs transcribed speech to prepare a recap.",
  ];
}

export function indexMeetingEvidence(tracks: Meeting["tracks"]) {
  return new Map(
    tracks.flatMap((track) =>
      track.segments.map(
        (segment) =>
          [segment.id, { ...segment, source: track.source }] as const,
      ),
    ),
  );
}
export function MeetingSummary({
  meeting,
  evidence,
  onEvidence,
}: {
  meeting: Meeting;
  evidence: ReadonlyMap<string, EvidenceTurn>;
  onEvidence: (turn: EvidenceTurn, opener: HTMLButtonElement) => void;
}) {
  const analysis = meeting.analysis?.stale ? null : meeting.analysis;
  if (!analysis) {
    const [title, description] = summaryState(meeting);
    return (
      <div role="status" className="rounded-lg border border-border bg-surface">
        <WorkspaceState
          artwork={
            <IconTile>
              <FileText />
            </IconTile>
          }
          title={title}
          description={description}
        />
      </div>
    );
  }
  const content = analysis.response.analysis;
  const takeaways = content.overview.filter(
    (item) =>
      !/^\[(What you own|How you contributed|How people responded|Try next time)\] /.test(
        item.text,
      ),
  );
  const blocks = [
    {
      key: "takeaway",
      title: "What changed",
      items: takeaways,
    },
    {
      key: "decisions",
      title: "Decisions",
      items: content.decisions,
    },
    {
      key: "questions",
      title: "Open questions",
      items: content.open_questions,
    },
  ].filter(({ items }) => items.length > 0);
  return (
    <div className="meeting-recap">
      {blocks.map(({ key, title, items }) => (
        <section key={key} className="meeting-recap-section" data-section={key}>
          <h3 className="meeting-recap-heading">{title}</h3>
          <ul className="meeting-recap-items">
            {items.map((item, index) => (
              <li key={index}>
                <p className="meeting-recap-text select-text whitespace-pre-wrap wrap-anywhere">
                  {item.text}
                </p>
                <MeetingEvidence
                  evidence={evidence}
                  ids={item.evidence_ids}
                  onEvidence={onEvidence}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!blocks.length && (
        <WorkspaceState
          title="No takeaways found"
          description="Open the transcript to review the discussion."
        />
      )}
    </div>
  );
}

export function MeetingEvidence({
  evidence,
  ids,
  onEvidence,
}: {
  evidence: ReadonlyMap<string, EvidenceTurn>;
  ids: string[];
  onEvidence: (turn: EvidenceTurn, opener: HTMLButtonElement) => void;
}) {
  return (
    <span className="inline-flex shrink-0 flex-wrap gap-x-2">
      {[...new Set(ids)].map((id) => {
        const turn = evidence.get(id);
        if (!turn) return null;
        const time = formatTranscriptTime(turn.start_ms);
        return (
          <button
            type="button"
            key={id}
            onClick={(event) => onEvidence(turn, event.currentTarget)}
            aria-label={`Transcript evidence at ${time}`}
            className="meeting-citation"
          >
            {time}
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
        );
      })}
    </span>
  );
}

export function meetingCommitments(meeting: Meeting, timezone: string) {
  const content = meeting.analysis?.stale
    ? null
    : meeting.analysis?.response.analysis;
  if (!content) return [];
  const commitments = content.actions
    .filter((action) => action.owner === "me")
    .map((action) => ({
      text: [
        action.title,
        action.notes,
        action.due_at && Number.isFinite(Date.parse(action.due_at))
          ? `Due ${new Date(action.due_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: timezone })}`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
      evidence_ids: action.evidence_ids,
    }));
  return commitments.length
    ? commitments
    : content.overview
        .filter((item) => item.text.startsWith("[What you own] "))
        .map((item) => ({
          ...item,
          text: item.text.slice("[What you own] ".length),
        }));
}

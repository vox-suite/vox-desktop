import type { Meeting, MeetingSource, TranscriptSegment } from "./types";

export type EvidenceTurn = TranscriptSegment & { source: MeetingSource };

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
export function meetingCommitments(meeting: Meeting, timezone: string) {
  const content = meeting.analysis?.stale
    ? null
    : meeting.analysis?.response.analysis;
  if (!content) return [];
  const debrief = meeting.analysis?.debrief;
  const commitments = content.actions
    .filter(
      (action) =>
        action.owner === "me" ||
        (debrief?.schema_version === 3 &&
          debrief.personal_turn_ids.includes(action.evidence_ids[0])),
    )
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

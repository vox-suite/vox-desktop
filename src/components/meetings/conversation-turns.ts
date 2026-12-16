import type {
  Meeting,
  MeetingSource,
  TranscriptSegment,
} from "@/features/meetings/types";
export type TranscriptTurn = TranscriptSegment & { source: MeetingSource };

export function conversationTurns(tracks: Meeting["tracks"]) {
  return tracks
    .flatMap(({ source, segments }) =>
      segments.map((turn) => ({ ...turn, source })),
    )
    .sort(
      (a, b) => a.start_ms - b.start_ms || a.source.localeCompare(b.source),
    );
}

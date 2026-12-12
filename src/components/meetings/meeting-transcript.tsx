import { WorkspaceState } from "@/components/ui/workspace-state";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";
import type {
  Meeting,
  MeetingSource,
  TranscriptSegment,
} from "@/features/meetings/types";

const PAGE_SIZE = 200;

type TranscriptTurn = TranscriptSegment & { source: MeetingSource };

function TranscriptTimeline({
  turns,
  myName,
}: {
  turns: TranscriptTurn[];
  myName: string;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const next = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = next.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect();
          setLimit((previous) => previous + PAGE_SIZE);
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [limit, turns.length]);

  return (
    <div>
      <ol
        aria-label="Transcript timeline"
        className="divide-y divide-border border-t border-border"
      >
        {turns.slice(0, limit).map((turn) => (
          <li
            key={`${turn.source}:${turn.id}`}
            className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3 py-3"
          >
            <span className="pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
              {formatTranscriptTime(turn.start_ms)}
            </span>
            <div className="min-w-0">
              <span
                className={`text-xs font-semibold ${turn.source === "mic" ? "text-foreground" : "text-muted-foreground"}`}
              >
                {turn.source === "mic" ? myName : "Other participants"}
              </span>
              <p className="mt-1 select-text wrap-break-word whitespace-pre-wrap text-sm leading-relaxed">
                {turn.text}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {turns.length > limit && <div ref={next} aria-hidden className="h-px" />}
    </div>
  );
}

export function MeetingTranscript({
  meeting,
  myName,
}: {
  meeting: Meeting;
  myName: string;
}) {
  const [source, setSource] = useState<MeetingSource | "all">("all");
  const { turns, hasBothSources } = useMemo(() => {
    const tracks = meeting.tracks.filter((track) => track.segments.length);
    const hasBothSources =
      tracks.some((track) => track.source === "mic") &&
      tracks.some((track) => track.source === "system");
    const turns = tracks
      .flatMap((track) =>
        track.segments.map((segment) => ({
          ...segment,
          source: track.source,
        })),
      )
      .sort(
        (a, b) => a.start_ms - b.start_ms || a.source.localeCompare(b.source),
      );
    return { turns, hasBothSources };
  }, [meeting.tracks]);
  const visible = turns.filter(
    (turn) => !hasBothSources || source === "all" || source === turn.source,
  );
  if (!turns.length) {
    const pending =
      meeting.state === "recording" ||
      (meeting.audio_available && !meeting.audio_cleanup_pending);
    return (
      <div className="rounded-lg border border-border bg-surface" role="status">
        <WorkspaceState
          artwork={
            <IconTile>
              <AudioLines />
            </IconTile>
          }
          title={pending ? "Transcript pending" : "No transcript available"}
          description={
            pending
              ? "Vox transcribes the recording after the call ends."
              : "This meeting has no saved speech."
          }
        />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {meeting.audio_cleanup_pending && (
        <p className="text-xs text-muted-foreground" role="status">
          Transcript saved. Temporary audio cleanup is pending.
        </p>
      )}
      {hasBothSources && (
        <div
          role="group"
          aria-label="Transcript source"
          className="flex flex-wrap gap-1.5"
        >
          {(
            [
              ["all", "All speech"],
              ["mic", myName],
              ["system", "Other participants"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              size="xs"
              variant={source === value ? "secondary" : "ghost"}
              aria-pressed={source === value}
              onClick={() => setSource(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      {hasBothSources &&
        source === "all" &&
        !meeting.cross_source_alignment_verified && (
          <p className="text-xs text-muted-foreground">
            Turn order is approximate because the two audio tracks use separate
            clocks.
          </p>
        )}
      <TranscriptTimeline key={source} turns={visible} myName={myName} />
    </div>
  );
}

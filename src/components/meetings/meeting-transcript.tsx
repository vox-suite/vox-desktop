import { WorkspaceState } from "@/components/ui/workspace-state";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, Volume2 } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";
import type { Meeting } from "@/features/meetings/types";

const PAGE_SIZE = 200;

function TranscriptTrack({
  track,
  myName,
}: {
  track: Meeting["tracks"][number];
  myName: string;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const next = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = next.current;
    if (!target) return;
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
  }, [limit, track.segments.length]);

  const local = track.source === "mic";
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <IconTile>
          {local ? <Mic aria-hidden /> : <Volume2 aria-hidden />}
        </IconTile>
        {local ? myName : "Other participants"}
      </h3>
      <ol className="divide-y divide-border border-t border-border">
        {track.segments.slice(0, limit).map((segment) => (
          <li
            key={segment.id}
            className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3 py-2.5"
          >
            <span className="pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
              {formatTranscriptTime(segment.start_ms)}
            </span>
            <p className="select-text wrap-break-word whitespace-pre-wrap text-sm leading-relaxed">
              {segment.text}
            </p>
          </li>
        ))}
      </ol>
      {track.segments.length > limit && (
        <div ref={next} aria-hidden className="h-px" />
      )}
    </section>
  );
}

export function MeetingTranscript({
  meeting,
  myName,
}: {
  meeting: Meeting;
  myName: string;
}) {
  const tracks = meeting.tracks.filter((track) => track.segments.length);
  if (!tracks.length) {
    const pending =
      meeting.state === "recording" ||
      Boolean(meeting.auto_summary && meeting.audio_available);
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
      {tracks.length > 1 && (
        <p className="text-xs text-muted-foreground">
          Timestamps are relative to each audio track.
        </p>
      )}
      {[...tracks]
        .sort((a, b) => a.source.localeCompare(b.source))
        .map((track) => (
          <TranscriptTrack key={track.source} track={track} myName={myName} />
        ))}
    </div>
  );
}

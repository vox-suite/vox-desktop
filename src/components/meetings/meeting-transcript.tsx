import { WorkspaceState } from "@/components/ui/workspace-state";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";
import type { Meeting, MeetingSource } from "@/features/meetings/types";

import type { TranscriptTurn } from "./conversation-turns";

const PAGE_SIZE = 200;

function TranscriptTimeline({
  turns,
  segmentId,
}: {
  turns: TranscriptTurn[];
  segmentId?: string;
}) {
  const targetIndex = turns.findIndex((turn) => turn.id === segmentId);
  const [limit, setLimit] = useState(() =>
    Math.max(PAGE_SIZE, targetIndex + 1),
  );
  const targetTurn = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!targetTurn.current) return;
    targetTurn.current.scrollIntoView({ block: "nearest" });
    targetTurn.current.focus({ preventScroll: true });
  }, [segmentId]);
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
      <ol aria-label="Transcript timeline" className="meeting-transcript-list">
        {turns.slice(0, limit).map((turn) => (
          <li
            key={`${turn.source}:${turn.id}`}
            ref={turn.id === segmentId ? targetTurn : undefined}
            tabIndex={turn.id === segmentId ? -1 : undefined}
            data-cited={turn.id === segmentId}
            data-source={turn.source}
            className="meeting-transcript-turn"
          >
            <span className="meeting-transcript-time">
              {formatTranscriptTime(turn.start_ms)}
            </span>
            <div className="min-w-0">
              <span
                className="meeting-transcript-source"
                data-source={turn.source}
              >
                {turn.source === "mic" ? (
                  <Mic className="size-3" aria-hidden />
                ) : (
                  <Monitor className="size-3" aria-hidden />
                )}
                {turn.speaker ??
                  (turn.source === "mic"
                    ? "Your microphone"
                    : "Computer audio")}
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
  delayed,
  meeting,
  turns,
  segmentId,
}: {
  meeting: Meeting;
  delayed?: boolean;
  turns: TranscriptTurn[];
  segmentId?: string;
}) {
  const [source, setSource] = useState<MeetingSource | "all">("all");
  const hasBothSources =
    turns.some((turn) => turn.source === "mic") &&
    turns.some((turn) => turn.source === "system");
  const visible = turns.filter(
    (turn) => !hasBothSources || source === "all" || source === turn.source,
  );
  if (!turns.length) {
    const pending =
      meeting.state === "recording" ||
      (meeting.audio_available && !meeting.audio_cleanup_pending);
    return (
      <div role="status">
        <WorkspaceState
          artwork={
            <IconTile>
              <AudioLines />
            </IconTile>
          }
          title={
            delayed
              ? "Transcription paused"
              : pending
                ? "Transcript pending"
                : "No transcript available"
          }
          description={
            delayed
              ? "No speech has been transcribed yet."
              : meeting.state === "recording" && meeting.auto_summary
                ? "After the first 30-second clip, transcript updates can take up to five minutes."
                : pending
                  ? "Vox transcribes the recording after the call ends."
                  : "This meeting has no saved speech."
          }
        />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {meeting.state === "recording" && (
        <p role="status" className="text-xs text-muted-foreground">
          Live draft · Updates as each clip finishes
        </p>
      )}
      {meeting.state !== "recording" &&
        !meeting.audio_available &&
        !hasBothSources &&
        meeting.mic_frames > 0 &&
        meeting.system_frames > 0 && (
          <p className="text-xs text-muted-foreground">
            {turns[0].source === "mic"
              ? "No speech was saved from computer audio."
              : "No speech was saved from the microphone."}
          </p>
        )}
      {meeting.audio_cleanup_pending && (
        <p className="text-xs text-muted-foreground" role="status">
          Transcript saved. Temporary audio cleanup is pending.
        </p>
      )}
      {hasBothSources && (
        <div
          role="group"
          aria-label="Transcript source"
          className="meeting-source-filter flex flex-wrap gap-1.5"
        >
          {(
            [
              ["all", "All speech"],
              ["mic", "Your microphone"],
              ["system", "Computer audio"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              size="xs"
              variant={source === value ? "secondary" : "ghost"}
              data-source={value}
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
      <TranscriptTimeline key={source} turns={visible} segmentId={segmentId} />
    </div>
  );
}

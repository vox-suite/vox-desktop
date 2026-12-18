import { useMemo, useState } from "react";
import type { TranscriptTurn } from "./conversation-turns";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";

export function MeetingConversation({
  turns,
  duration,
  selected,
  onJump,
}: {
  turns: TranscriptTurn[];
  duration: number;
  selected?: string;
  onJump: (id: string) => void;
}) {
  const [preview, setPreview] = useState<number>();
  const current = Math.max(
    0,
    turns.findIndex((turn) => turn.id === selected),
  );
  const index = preview !== undefined && turns[preview] ? preview : current;
  const target = turns[index];
  const { span, paths } = useMemo(() => {
    const span = turns.reduce(
      (end, turn) => Math.max(end, turn.end_ms),
      Math.max(duration, 1),
    );
    const paths = { mic: "", system: "" };
    for (const turn of turns) {
      const start = (100 * turn.start_ms) / span;
      const width = Math.max(
        0.12,
        (100 * (turn.end_ms - turn.start_ms)) / span,
      );
      paths[turn.source] +=
        `M${start} ${turn.source === "mic" ? 1 : 15}h${width}v12H${start}Z`;
    }
    return { span, paths };
  }, [duration, turns]);
  const label =
    (target.speaker ??
      (target.source === "mic" ? "Your microphone" : "Computer audio")) +
    " · " +
    formatTranscriptTime(target.start_ms);
  function locate(button: HTMLButtonElement, x: number, y: number) {
    const bounds = button.getBoundingClientRect();
    const time = (span * (x - bounds.left)) / bounds.width;
    const source = y < bounds.top + bounds.height / 2 ? "mic" : "system";
    let nearest = 0;
    let distance = Infinity;
    turns.forEach((turn, i) => {
      const gap = Math.max(0, turn.start_ms - time, time - turn.end_ms);
      if (gap < distance || (gap === distance && turn.source === source)) {
        nearest = i;
        distance = gap;
      }
    });
    return nearest;
  }
  return (
    <div className="meeting-conversation">
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span>{preview === undefined ? "Jump to transcript" : label}</span>
        <span className="tabular-nums">
          {turns.length} {turns.length === 1 ? "turn" : "turns"}
        </span>
      </div>
      <button
        type="button"
        className="meeting-strip"
        aria-label={"Jump to transcript, " + label}
        aria-description="Use the left and right arrow keys to choose a turn, then press Enter to open it."
        onPointerMove={(e) =>
          setPreview(locate(e.currentTarget, e.clientX, e.clientY))
        }
        onPointerLeave={() => setPreview(undefined)}
        onBlur={() => setPreview(undefined)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            setPreview(
              Math.min(
                turns.length - 1,
                Math.max(0, index + (e.key === "ArrowRight" ? 1 : -1)),
              ),
            );
          }
        }}
        onClick={(e) =>
          onJump(
            turns[
              e.detail ? locate(e.currentTarget, e.clientX, e.clientY) : index
            ].id,
          )
        }
      >
        <svg aria-hidden viewBox="0 0 100 28" preserveAspectRatio="none">
          <path data-source="mic" d={paths.mic} />
          <path data-source="system" d={paths.system} />
        </svg>
        <span
          aria-hidden
          className="meeting-cursor"
          style={{ left: (100 * target.start_ms) / span + "%" }}
        />
      </button>
    </div>
  );
}

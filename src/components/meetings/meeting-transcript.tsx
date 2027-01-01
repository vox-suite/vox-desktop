import { WorkspaceState } from "@/components/ui/workspace-state";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, Monitor, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  Meeting,
  MeetingSource,
  SpeakerRename,
} from "@/features/meetings/types";

import type { TranscriptTurn } from "./conversation-turns";

const PAGE_SIZE = 200;

function TranscriptTimeline({
  onEdit,
  turns,
  segmentId,
}: {
  onEdit?: (turn: TranscriptTurn, opener: HTMLButtonElement) => void;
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
                {onEdit && turn.speaker ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="h-auto min-h-6 px-1 whitespace-normal wrap-anywhere"
                    aria-label={`Rename speaker ${turn.speaker}`}
                    onClick={(event) => onEdit(turn, event.currentTarget)}
                  >
                    {turn.speaker}
                    <Pencil className="size-3" aria-hidden />
                  </Button>
                ) : (
                  (turn.speaker ??
                  (turn.source === "mic"
                    ? "Your microphone"
                    : "Computer audio"))
                )}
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
  renameSpeaker,
  meeting,
  turns,
  segmentId,
}: {
  meeting: Meeting;
  renameSpeaker?: (edit: SpeakerRename) => Promise<void>;
  delayed?: boolean;
  turns: TranscriptTurn[];
  segmentId?: string;
}) {
  const [editing, setEditing] = useState<SpeakerRename>();
  const opener = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const name = editing?.name.trim() ?? "";
  const duplicate =
    editing &&
    turns.some(
      (t) =>
        t.source === editing.source &&
        t.speaker !== editing.previous &&
        t.speaker?.trim().toLowerCase() === name.toLowerCase(),
    );
  const invalid =
    name.includes("[") ||
    name.includes("]") ||
    new TextEncoder().encode(name).length > 192;
  const valid = !!name && name !== editing?.previous && !duplicate && !invalid;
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
      <TranscriptTimeline
        key={source}
        turns={visible}
        segmentId={segmentId}
        onEdit={
          renameSpeaker
            ? (turn, button) => {
                if (!turn.speaker) return;
                opener.current = button;
                setError("");
                setEditing({
                  source: turn.source,
                  previous: turn.speaker,
                  name: turn.speaker,
                  revision: meeting.revision,
                });
              }
            : undefined
        }
      />
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!saving && !open) setEditing(undefined);
        }}
      >
        <DialogContent
          showCloseButton={!saving}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename speaker</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Change every “{editing?.previous}” label on{" "}
              {editing?.source === "mic"
                ? "the microphone track"
                : "the computer audio track"}{" "}
              in this meeting. The recap and tasks stay unchanged.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!editing || !renameSpeaker || !valid || saving) return;
              setSaving(true);
              try {
                await renameSpeaker({ ...editing, name });
                setEditing(undefined);
              } catch {
                setError(
                  "Couldn’t save this name. Reopen the meeting and try again.",
                );
              } finally {
                setSaving(false);
              }
            }}
          >
            <Input
              aria-label="Speaker name"
              maxLength={96}
              disabled={saving}
              value={editing?.name ?? ""}
              onFocus={(event) => event.target.select()}
              onChange={(event) => {
                setError("");
                if (editing)
                  setEditing({ ...editing, name: event.target.value });
              }}
            />
            {(error || duplicate || invalid) && (
              <p role="alert" className="text-sm text-destructive">
                {error ||
                  (duplicate
                    ? "Another speaker already uses that name."
                    : "Use a shorter name without square brackets.")}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => setEditing(undefined)}
              >
                Cancel
              </Button>
              <Button disabled={!valid || saving}>
                {saving ? "Saving…" : "Save name"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

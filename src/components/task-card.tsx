import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Undo2,
  Mic,
  MessageCircle,
  NotebookPen,
  Sun,
  Sparkles,
  UserRound,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { groups, type Task, type Status } from "./task-model";

const origins = {
  voice: [Mic, "Voice chat"],
  chat: [MessageCircle, "Vox chat"],
  day_event: [Sun, "Day review"],
  agent: [Sparkles, "From Vox"],
  manual: [UserRound, "Personal"],
  meeting: [NotebookPen, "Meeting"],
  meeting_unassigned: [NotebookPen, "Meeting"],
} as const;
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const shortFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function deadline(due: Date, asOf: number) {
  const day = new Date(asOf);
  if (day.toDateString() === due.toDateString())
    return "today, " + timeFormat.format(due);
  if (day.getFullYear() !== due.getFullYear()) return dateFormat.format(due);
  day.setDate(day.getDate() + 1);
  return day.toDateString() === due.toDateString()
    ? "tomorrow, " + timeFormat.format(due)
    : shortFormat.format(due);
}

export function TaskCard({
  asOf,
  task,
  busy,
  saving,
  openMeeting,
  move,
}: {
  asOf: number;
  task: Task;
  busy: boolean;
  saving: boolean;
  openMeeting: (id: string) => void;
  move: (state: Status) => void;
}) {
  const { state, meeting_id: meeting } = task;
  const due = new Date(task.due);
  const overdue = state === "confirmed" && due.getTime() <= asOf;
  const unclear =
    task.origin === "meeting_unassigned" &&
    state !== "confirmed" &&
    state !== "done";
  const [Icon, origin] = origins[task.origin] ?? origins.manual;
  const action = groups[state].action;
  const prefix = overdue
    ? "Overdue · "
    : state === "suggested"
      ? "Expires "
      : state === "expired"
        ? "Expired "
        : state === "confirmed"
          ? "Due "
          : "Deadline · ";
  return (
    <li className="task-entry" data-state={state} aria-busy={saving}>
      <div className="task-content">
        <h3>{task.title}</h3>
        <div className="task-metadata">
          {meeting ? (
            <Button
              variant="link"
              size="xs"
              aria-label="Open meeting"
              className="h-auto gap-1 p-0 text-xs"
              onClick={() => openMeeting(meeting)}
            >
              <NotebookPen />
              Meeting
              <ArrowUpRight />
            </Button>
          ) : (
            <span>
              <Icon />
              {origin}
            </span>
          )}
          {unclear && <span className="task-ownership">Review ownership</span>}
        </div>
      </div>
      <time
        dateTime={task.due}
        title={dateFormat.format(due)}
        className={overdue ? "text-destructive" : "text-muted-foreground"}
      >
        <CalendarClock aria-hidden />
        {prefix}
        {deadline(due, asOf)}
        {task.estimated && <span>· Estimated</span>}
      </time>
      {action && (
        <div className="task-actions">
          {state === "suggested" && (
            <Button
              disabled={busy}
              size="sm"
              variant="ghost"
              className="mr-auto text-muted-foreground"
              onClick={() => move("dismissed")}
            >
              Dismiss
            </Button>
          )}
          <Button
            size="sm"
            variant={state === "suggested" ? "secondary" : "ghost"}
            disabled={busy}
            onClick={() => move(action.next)}
          >
            {saving ? (
              <Loader2 className="motion-safe:animate-spin" />
            ) : state === "done" ? (
              <Undo2 />
            ) : (
              <Check />
            )}
            {action.label}
          </Button>
        </div>
      )}
    </li>
  );
}

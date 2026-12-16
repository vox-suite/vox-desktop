import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Undo2,
  ListChecks,
  NotebookPen,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { groups, origins, type Task, type Status } from "./task-model";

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
  selected,
  onSelect,
  onDragTask,
  move,
}: {
  asOf: number;
  task: Task;
  busy: boolean;
  saving: boolean;
  openMeeting: (id: string) => void;
  selected: boolean;
  onDragTask: (id?: string) => void;
  onSelect: (button: HTMLButtonElement) => void;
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

  const prefix = overdue
    ? "Overdue · "
    : state === "suggested"
      ? "Expires "
      : state === "expired"
        ? "Expired "
        : state === "confirmed"
          ? "Due "
          : "Deadline · ";
  const controls = (
    <TaskActions state={state} busy={busy} saving={saving} move={move} />
  );
  const created = state === "suggested" && task.created_at;
  const displayed = created ? new Date(created) : due;
  return (
    <li
      className="task-entry"
      data-state={state}
      data-selected={selected}
      aria-busy={saving}
    >
      <div className="task-content">
        <h3>
          <button
            type="button"
            className="task-open"
            draggable={!busy}
            onDragStart={(event) => {
              if (busy) {
                event.preventDefault();
                return;
              }
              const card = event.currentTarget.closest("li")!;
              const bounds = card.getBoundingClientRect();
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("application/x-vox-task", task.id);
              event.dataTransfer.setDragImage(
                card,
                event.clientX - bounds.left,
                event.clientY - bounds.top,
              );
              onDragTask(task.id);
            }}
            onDragEnd={() => onDragTask()}
            aria-expanded={selected}
            aria-controls={selected ? "task-details" : undefined}
            onClick={(e) => onSelect(e.currentTarget)}
          >
            {task.title}
          </button>
        </h3>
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
          {!!task.subtasks?.length && (
            <span title="Subtasks completed">
              <ListChecks />
              {task.subtasks.filter((step) => step.done).length}/
              {task.subtasks.length}
            </span>
          )}
          {unclear && <span className="task-ownership">Review ownership</span>}
        </div>
      </div>
      <time
        dateTime={created || task.due}
        title={dateFormat.format(displayed)}
        className={overdue ? "text-destructive" : "text-muted-foreground"}
      >
        <CalendarClock aria-hidden />
        {created ? "Created " : prefix}
        {deadline(displayed, asOf)}
        {!created && task.estimated && <span>· Estimated</span>}
      </time>
      {controls}
    </li>
  );
}

export function TaskActions({
  state,
  busy,
  saving,
  move,
}: {
  state: Status;
  busy: boolean;
  saving: boolean;
  move: (state: Status) => void;
}) {
  const action = groups[state].action;
  return (
    action && (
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
    )
  );
}

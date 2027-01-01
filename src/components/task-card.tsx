import {
  ArrowUpRight,
  X,
  Check,
  Undo2,
  Circle,
  Loader2,
  CalendarDays,
  CircleCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Effort } from "./task-workload";
import { groups, origins, type Task, type Status } from "./task-model";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const shortDate = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

function deadline(due: Date, asOf: number, estimated: boolean) {
  const today = new Date(asOf);
  if (today.toDateString() === due.toDateString())
    return "Today, " + timeFormat.format(due);
  const date =
    today.getFullYear() === due.getFullYear()
      ? shortDate.format(due)
      : due.toLocaleDateString(undefined, { dateStyle: "medium" });
  return estimated ? date : date + ", " + timeFormat.format(due);
}

export function TaskCard({
  estimate,
  byEffort,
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
  estimate: (minutes: number | null) => void;
  byEffort: boolean;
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
  const [Source, origin] = origins[task.origin] ?? origins.manual;
  const issue =
    task.origin === "devrev" && !meeting
      ? task.title.match(/^(ISS-\d+)\s*·\s*(.+)$/)
      : null;

  const prefix = overdue
    ? "Overdue · "
    : state === "suggested"
      ? "Expires "
      : state === "expired"
        ? "Expired "
        : state === "confirmed"
          ? "Due "
          : "Deadline · ";
  const active = state === "confirmed";
  const steps = task.subtasks ?? [];
  const completed = steps.filter((step) => step.done).length;
  const controls = (
    <TaskActions
      compact
      state={state}
      busy={busy}
      saving={saving}
      move={move}
    />
  );
  const created = state === "suggested" && task.created_at;
  const displayed = created ? new Date(created) : due;
  const dateLabel = created ? "Created " : prefix;
  const estimated = !created && task.estimated;
  const fullDate =
    dateLabel +
    dateFormat.format(displayed) +
    (estimated ? " (estimated)" : "");
  return (
    <li
      className="task-entry"
      data-state={state}
      data-selected={selected}
      aria-busy={saving}
    >
      {active && controls}
      {state === "done" && (
        <CircleCheck className="size-5 text-success" aria-hidden />
      )}
      <div className="task-content">
        <h3>
          <button
            type="button"
            className="task-open"
            title={fullDate}
            aria-label={issue ? task.title : undefined}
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
            {issue?.[2] ?? task.title}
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
              <Source aria-hidden /> Meeting
              <ArrowUpRight />
            </Button>
          ) : (
            <span
              className={issue ? "font-mono" : undefined}
              title={issue ? origin : undefined}
            >
              <Source aria-hidden />
              {issue?.[1] ?? origin}
            </span>
          )}
          {steps.length > 0 && state !== "done" && (
            <span
              className="task-steps"
              title={
                steps.find((step) => !step.done)?.title ?? "All steps complete"
              }
            >
              <span
                className="task-step-meter"
                data-continuous={steps.length > 8}
                aria-hidden
              >
                {steps.length <= 8 ? (
                  steps.map((step) => <i key={step.id} data-done={step.done} />)
                ) : (
                  <i
                    style={{ width: (100 * completed) / steps.length + "%" }}
                    data-done="true"
                  />
                )}
              </span>
              {completed}/{steps.length} {steps.length === 1 ? "step" : "steps"}
            </span>
          )}
          {unclear && <span className="task-ownership">Review ownership</span>}
        </div>
      </div>
      {state !== "done" && (
        <time
          dateTime={created || task.due}
          title={fullDate}
          aria-label={fullDate}
          className={
            overdue && byEffort ? "text-destructive" : "text-muted-foreground"
          }
        >
          <CalendarDays aria-hidden className="size-3.5" />
          <span>
            {active && !(overdue && byEffort) ? (
              <span className="sr-only">{dateLabel}</span>
            ) : (
              dateLabel
            )}
            {created
              ? shortDate.format(displayed)
              : deadline(displayed, asOf, estimated)}
            {estimated && " (est.)"}
          </span>
        </time>
      )}
      {active ? (
        <Effort task={task} busy={busy} onChange={estimate} />
      ) : (
        controls
      )}
    </li>
  );
}

export function TaskActions({
  compact = false,
  state,
  busy,
  saving,
  move,
}: {
  compact?: boolean;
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
            size={compact ? "icon-sm" : "sm"}
            variant="ghost"
            aria-label="Dismiss"
            title="Dismiss"
            className="text-muted-foreground"
            onClick={() => move("dismissed")}
          >
            {compact ? <X /> : "Dismiss"}
          </Button>
        )}
        <Button
          size={compact ? "icon-sm" : "sm"}
          aria-label={action.label}
          title={action.label}
          variant={state === "suggested" && !compact ? "secondary" : "ghost"}
          disabled={busy}
          onClick={() => move(action.next)}
        >
          {saving ? (
            <Loader2 className="motion-safe:animate-spin" />
          ) : state === "done" ? (
            <Undo2 />
          ) : compact && state !== "suggested" ? (
            <>
              <Circle />
              <Check className="task-check" />
            </>
          ) : (
            <Check />
          )}
          {!compact && action.label}
        </Button>
      </div>
    )
  );
}

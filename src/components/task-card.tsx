import { ArrowUpRight, CalendarClock, Check } from "lucide-react";
import { Button } from "@/components/ui/button";

import { groups, type Task, type Status } from "./task-model";

const origins: Partial<Record<Task["origin"], string>> = {
  voice: "Voice chat",
  chat: "Vox chat",
  day_event: "Day review",
  agent: "From Vox",
};
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function TaskCard({
  asOf,
  task,
  board,
  busy,
  openMeeting,
  move,
}: {
  asOf: number;
  task: Task;
  board: boolean;
  busy: boolean;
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
  const action = groups[state].action;
  return (
    <li
      className={
        board
          ? "min-w-0 rounded-xl border border-border bg-surface p-4"
          : "flex flex-wrap items-center justify-between gap-2 py-3 px-1"
      }
    >
      <div className={board ? "" : "min-w-48 flex-1"}>
        <div className="flex min-h-5 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {meeting ? (
            <Button
              variant="link"
              size="xs"
              aria-label="Open meeting"
              className="h-auto gap-1 p-0 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => openMeeting(meeting)}
            >
              Meeting
              <ArrowUpRight className="size-3" />
            </Button>
          ) : (
            (origins[task.origin] ?? "Personal")
          )}
          {unclear && (
            <span className="rounded-md bg-warning/10 px-1.5 py-0.5 font-medium text-warning">
              Review ownership
            </span>
          )}
        </div>
        <h3
          className={
            "my-2 font-sans text-sm font-semibold leading-5 [overflow-wrap:anywhere] " +
            (state === "done" ? "text-muted-foreground line-through" : "")
          }
        >
          {task.title}
        </h3>
        <time
          dateTime={task.due}
          title={dateFormat.format(due)}
          className={
            "flex flex-wrap items-center gap-1.5 text-xs " +
            (overdue ? "text-destructive" : "text-muted-foreground")
          }
        >
          <CalendarClock aria-hidden className="size-3.5" />
          {overdue ? "Overdue · " : state === "suggested" ? "Expires " : "Due "}
          {dateFormat.format(due)}
          {task.estimated && <span>· Estimated</span>}
        </time>
      </div>
      {action && (
        <div
          className={
            "flex flex-wrap items-center justify-end gap-1 " +
            (board ? "mt-4" : "")
          }
        >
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
            variant={state === "suggested" ? "default" : "outline"}
            disabled={busy}
            onClick={() => move(action.next)}
          >
            {state !== "done" && <Check />}
            {action.label}
          </Button>
        </div>
      )}
    </li>
  );
}

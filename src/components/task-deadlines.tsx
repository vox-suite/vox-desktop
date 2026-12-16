import { ClockAlert, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { duration, type Task } from "./task-model";

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });

export function TaskDeadlines({
  tasks,
  asOf,
  filter,
  onFilter,
}: {
  tasks: Task[];
  asOf: number;
  filter: string;
  onFilter: (value: string) => void;
}) {
  const byDate = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = new Date(task.due).toDateString();
    const bucket = byDate.get(key);
    if (bucket) bucket.push(task);
    else byDate.set(key, [task]);
  }
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(asOf);
    date.setDate(date.getDate() + index);
    const key = date.toDateString();
    const items = byDate.get(key) ?? [];
    const active = items.filter((task) => task.state === "confirmed");
    const minutes = active.reduce(
      (sum, t) => sum + (t.remaining_minutes ?? 0),
      0,
    );
    const missing = active.filter((t) => !t.remaining_minutes).length;
    return { date, key, items, active, minutes, missing };
  });
  const peak = Math.max(1, ...days.map((day) => day.active.length));
  const overdue = tasks.filter(
    (task) => task.state === "confirmed" && Date.parse(task.due) <= asOf,
  ).length;
  return (
    <div
      role="group"
      aria-label="Filter by due date"
      className="task-deadlines"
    >
      <Button
        size="sm"
        variant="ghost"
        aria-pressed={!filter}
        onClick={() => onFilter("")}
      >
        <Layers />
        All dates
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="task-late"
        aria-pressed={filter === "overdue"}
        onClick={() => onFilter(filter === "overdue" ? "" : "overdue")}
      >
        <ClockAlert />
        Overdue {overdue > 0 && <span>{overdue}</span>}
      </Button>
      <div className="task-week">
        {days.map(({ date, key, items, active, minutes, missing }, i) => {
          const description =
            fullDate.format(date) +
            " · " +
            items.length +
            (items.length === 1 ? " task" : " tasks") +
            " · " +
            active.length +
            " to do" +
            (minutes ? " · " + duration(minutes) + " estimated" : "") +
            (missing ? " · " + missing + " unestimated" : "");
          return (
            <button
              type="button"
              key={key}
              title={description}
              aria-label={(i === 0 ? "Today, " : "") + description}
              aria-pressed={filter === key}
              onClick={() => onFilter(filter === key ? "" : key)}
            >
              <span className="task-day-label">
                {i === 0 ? "Today" : weekday.format(date)}
              </span>
              <strong>{date.getDate()}</strong>
              <span aria-hidden className="task-day-load">
                {active.length > 0 ? (
                  <>
                    <span className="task-day-bar">
                      <i
                        style={{ width: (100 * active.length) / peak + "%" }}
                      />
                    </span>
                    <span>{active.length} to do</span>
                  </>
                ) : items.length ? (
                  <span>
                    {items.some((t) => t.state === "suggested")
                      ? "Review"
                      : "Done"}
                  </span>
                ) : (
                  <span>–</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

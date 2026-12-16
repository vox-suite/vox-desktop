import { ClockAlert, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Task } from "./task-model";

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
    return {
      date,
      key,
      items: byDate.get(key) ?? [],
    };
  });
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
        Overdue <span>{overdue}</span>
      </Button>
      <div className="task-week">
        {days.map(({ date, key, items }, i) => {
          const description =
            fullDate.format(date) +
            " · " +
            items.length +
            (items.length === 1 ? " task" : " tasks");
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
              <span aria-hidden className="task-dots">
                {items.slice(0, items.length > 4 ? 1 : 4).map((task) => (
                  <i key={task.id} data-state={task.state} />
                ))}
                {items.length > 4 && <span>+{items.length - 1}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

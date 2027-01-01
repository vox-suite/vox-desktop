import { ChevronDown, Timer, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { duration, type Task } from "./task-model";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function Effort({
  task,
  busy,
  onChange,
}: {
  task: Task;
  busy: boolean;
  onChange: (minutes: number | null) => void;
}) {
  const value = task.remaining_minutes;
  const automatic = !!task.effort_sources?.length;
  const source = automatic
    ? "Vox estimate using " + task.effort_sources?.join(", ")
    : value
      ? "Your estimate"
      : "Let Vox estimate or choose a time";
  const options = [
    ...new Set([
      15,
      30,
      45,
      60,
      90,
      120,
      180,
      240,
      360,
      480,
      720,
      960,
      ...(value ? [value] : []),
    ]),
  ].sort((a, b) => a - b);
  return (
    <Select
      value={automatic ? "vox" : String(value ?? 0)}
      disabled={busy}
      onValueChange={(s) => onChange(Number(s) || null)}
    >
      <SelectTrigger
        aria-label={"Time left for " + task.title}
        size="sm"
        title={source}
        className="task-effort"
      >
        {automatic ? (
          <Sparkles className="size-3.5 text-action" aria-hidden />
        ) : (
          <Timer aria-hidden />
        )}
        <SelectValue>
          {automatic && value ? duration(value) : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {automatic && value && (
          <SelectItem value="vox">Vox · {duration(value)}</SelectItem>
        )}
        <SelectItem value="0">{value ? "Let Vox estimate" : "Auto"}</SelectItem>
        {options.map((m) => (
          <SelectItem key={m} value={String(m)}>
            {duration(m)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Workload({
  tasks,
  showSteps,
  showTime,
}: {
  tasks: Task[];
  showSteps: boolean;
  showTime: boolean;
}) {
  const minutes = tasks.reduce((sum, t) => sum + (t.remaining_minutes ?? 0), 0);
  const missing = tasks.filter((t) => !t.remaining_minutes).length;
  const steps = tasks
    .flatMap((t) => t.subtasks ?? [])
    .filter((step) => !step.done).length;
  return (
    <span className="task-workload">
      {showSteps && steps > 0 && (
        <span>
          {steps} open {steps === 1 ? "step" : "steps"}
        </span>
      )}
      {showTime && minutes > 0 && (
        <span>
          <Timer aria-hidden className="size-3.5" />
          {duration(minutes)} estimated
        </span>
      )}
      {missing > 0 && <span>{missing} unestimated</span>}
    </span>
  );
}

const deadlines = ["Overdue", "Today", "Tomorrow", "Next 5 days", "Later"];
const efforts = [
  "Up to 30 min",
  "31 min – 2 hours",
  "Over 2 hours",
  "5+ open steps",
  "2–4 open steps",
  "1 open step",
  "Needs estimate",
];

function effortBucket(task: Task) {
  const minutes = task.remaining_minutes;
  if (minutes) return efforts[minutes <= 30 ? 0 : minutes <= 120 ? 1 : 2];
  const steps = task.subtasks?.filter((step) => !step.done).length ?? 0;
  return efforts[steps >= 5 ? 3 : steps >= 2 ? 4 : steps === 1 ? 5 : 6];
}

function bucket(task: Task, asOf: number) {
  const due = Date.parse(task.due);
  if (due <= asOf) return "Overdue";
  const day = new Date(asOf);
  day.setHours(0, 0, 0, 0);
  for (const [offset, label] of [
    [1, "Today"],
    [1, "Tomorrow"],
    [5, "Next 5 days"],
  ] as const) {
    day.setDate(day.getDate() + offset);
    if (due < day.getTime()) return label;
  }
  return "Later";
}

export function TaskRows({
  tasks,
  activeCount,
  active,
  byEffort,
  asOf,
  render,
}: {
  tasks: Task[];
  activeCount: number;
  active: boolean;
  byEffort: boolean;
  asOf: number;
  render: (task: Task) => ReactNode;
}) {
  if (!active) return <ul>{tasks.map(render)}</ul>;
  const grouped = new Map<string, Task[]>();
  for (const task of tasks) {
    const name = byEffort ? effortBucket(task) : bucket(task, asOf);
    const rows = grouped.get(name) ?? [];
    rows.push(task);
    grouped.set(name, rows);
  }
  return (byEffort ? efforts : deadlines).map((name) => {
    const rows = grouped.get(name);
    if (!rows) return null;
    return (
      <details
        key={name}
        open
        className="task-period"
        data-late={name === "Overdue"}
      >
        <summary className="vox-section-title">
          <ChevronDown aria-hidden className="size-3.5" />
          {name}
          <span>{rows.length}</span>
          <Workload
            tasks={rows}
            showTime={rows.length !== activeCount}
            showSteps={!byEffort || !!rows[0].remaining_minutes}
          />
        </summary>
        <ul>{rows.map(render)}</ul>
      </details>
    );
  });
}

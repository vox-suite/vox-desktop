import { useCallback, useEffect, useRef, useState } from "react";
import { Search, Plus, RefreshCw } from "lucide-react";
import { platform } from "@/platform";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";

import { TaskRows } from "./task-workload";
import { TaskDeadlines } from "./task-deadlines";
import "./tasks.css";
import { CanvasWorkbench } from "@/components/ui/canvas-panel";
import type { ChecklistChange } from "./task-checklist";
import { TaskDetails } from "./task-details";
import { TaskCard, TaskActions } from "./task-card";
import { duration, groups, origins, type Task } from "./task-model";

const path = "/v1/connector-accounts/tasks";
const states = ["confirmed", "suggested", "done"] as const;
function created(task: Task) {
  return Date.parse(task.created_at ?? "") || 0;
}

export function TasksPage({
  onOpenMeeting,
}: {
  onOpenMeeting: (id: string) => void;
}) {
  const [byEffort, setByEffort] = useState(false);
  const [asOf, setAsOf] = useState(Date.now);
  const [saved, setItems] = useState<Task[]>();
  const [moves, setMoves] = useState(new Map<string, Task["state"]>());
  const items = saved?.map((task) => {
    const state = moves.get(task.id);
    return state ? { ...task, state } : task;
  });
  const [dragId, setDragId] = useState<string>();
  const [overTarget, setOverTarget] = useState(false);
  function dragTask(id?: string) {
    setDragId(id);
    setOverTarget(false);
  }
  const [selectedId, select] = useState<string>();
  const selected = items?.find((task) => task.id === selectedId);
  const trigger = useRef<HTMLButtonElement | null>(null);
  function closeDetails() {
    select(undefined);
    trigger.current?.focus({ preventScroll: true });
  }

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<string>();
  const busy = saving !== undefined;
  const [selectedDate, setFilter] = useState("");
  const filter =
    selectedDate &&
    selectedDate !== "overdue" &&
    Date.parse(selectedDate) < new Date(asOf).setHours(0, 0, 0, 0)
      ? ""
      : selectedDate;
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [stale, setStale] = useState(false);
  const pendingRead = useRef<symbol | null>(null);
  const requestId = useRef("");
  const refresh = useCallback(async (afterWrite = false) => {
    if (pendingRead.current && !afterWrite) return;
    const current = Symbol();
    pendingRead.current = current;
    try {
      const data = await platform().http.request<Task[]>({
        method: "GET",
        path,
      });
      if (current === pendingRead.current) {
        setAsOf(Date.now());
        setItems(data);
        setStale(false);
      }
    } catch {
      if (current === pendingRead.current) setStale(true);
    } finally {
      if (current === pendingRead.current) pendingRead.current = null;
    }
  }, []);
  useEffect(() => {
    const reload = () => {
      if (!document.hidden) void refresh();
    };
    reload();
    const timer = setInterval(reload, 60000);
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("focus", reload);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("focus", reload);
    };
  }, [refresh]);
  const waitingForEstimate = saved?.some(
    (t) =>
      (t.state === "confirmed" || t.state === "suggested") &&
      !t.remaining_minutes,
  );
  useEffect(() => {
    if (!waitingForEstimate || busy) return;
    const handles = [7000, 20000].map((delay) =>
      setTimeout(() => {
        if (!document.hidden) void refresh();
      }, delay),
    );
    return () => handles.forEach(clearTimeout);
  }, [busy, waitingForEstimate, refresh]);
  async function move(task: Task, state: Task["state"]) {
    const { id } = task;
    if (moves.has(id)) return;
    setMoves((current) => new Map(current).set(id, state));
    setFailure("");
    setNotice("");
    try {
      await platform().http.request({
        method: "POST",
        path: path + "/" + id,
        body: { state },
      });
      setItems((current) =>
        current?.map((item) => (item.id === id ? { ...item, state } : item)),
      );
      if (state === "dismissed")
        select((current) => (current === id ? undefined : current));
      setNotice(
        state === "done"
          ? "Task completed"
          : state === "dismissed"
            ? "Suggestion dismissed"
            : task.state === "done"
              ? "Task reopened"
              : "Added to your To do list",
      );
    } catch {
      setFailure("Couldn’t move “" + task.title + "”. The change was undone.");
    } finally {
      setMoves((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      });
      void refresh(true);
    }
  }
  async function save(
    body: Record<string, string> | ChecklistChange,
    id?: string,
  ) {
    setSaving(id ?? "");
    setNotice("");
    setFailure("");
    try {
      await platform().http.request({
        method: "POST",
        path: id ? path + "/" + id : path,
        body,
      });
      setNotice(
        !id
          ? "Task added"
          : "description" in body
            ? "Description saved"
            : "remaining_minutes" in body
              ? "Time estimate updated"
              : "Subtasks updated",
      );
      if (!id) {
        setFilter("");
        setOpen(false);
        setQuery("");
      }
      return true;
    } catch {
      setFailure("Couldn’t save this task. Please try again.");
      return false;
    } finally {
      await refresh(true);
      setSaving(undefined);
    }
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2500);
    return () => clearTimeout(timer);
  }, [notice]);
  const search = query.trim().toLowerCase();
  const done = items?.filter((t) => t.state === "done").length ?? 0;

  const active = items?.filter((t) => t.state === "confirmed") ?? [];
  const total = active.length + done;
  const minutes = active.reduce(
    (sum, t) => sum + (t.remaining_minutes ?? 0),
    0,
  );
  const missing = active.filter((t) => !t.remaining_minutes).length;
  const review = items?.filter((t) => t.state === "suggested").length ?? 0;
  const matching = items?.filter(
    (t) =>
      t.state !== "expired" &&
      t.state !== "dismissed" &&
      (t.title.toLowerCase().includes(search) ||
        t.description?.toLowerCase().includes(search) ||
        t.subtasks?.some((step) => step.title.toLowerCase().includes(search))),
  );
  const filtered = matching?.filter(
    (t) =>
      !filter ||
      (filter === "overdue"
        ? t.state === "confirmed" && Date.parse(t.due) <= asOf
        : new Date(t.due).toDateString() === filter),
  );
  const dragged =
    dragId && !busy && !moves.has(dragId)
      ? filtered?.find((task) => task.id === dragId)
      : undefined;
  const destination = dragged && groups[dragged.state].action?.next;
  return (
    <PageContainer aria-label="Tasks" className="bg-sidebar">
      <CanvasWorkbench
        id="task-details"
        resizeLabel="Resize task details"
        widthKey="vox.tasks.inspector-width"
        panel={
          selected && (
            <TaskDetails
              key={selected.id}
              task={selected}
              origin={(origins[selected.origin] ?? origins.manual)[1]}
              busy={busy || moves.has(selected.id)}
              onClose={closeDetails}
              onOpenMeeting={onOpenMeeting}
              onChecklist={(change) => save(change, selected.id)}
              onSave={(description) => save({ description }, selected.id)}
            >
              {groups[selected.state].action && (
                <TaskActions
                  state={selected.state}
                  busy={busy || moves.has(selected.id)}
                  saving={saving === selected.id || moves.has(selected.id)}
                  move={(state) => void move(selected, state)}
                />
              )}
            </TaskDetails>
          )
        }
      >
        <PageContainer className="vox-canvas-panel @container/tasks tasks-page min-w-0 [grid-area:canvas]">
          <PageHeader className="flex-wrap gap-2">
            <div className="flex min-w-0 items-center gap-3">
              {items && (
                <svg className="task-ring" viewBox="0 0 40 40" aria-hidden>
                  <circle cx="20" cy="20" r="16" />
                  <circle
                    cx="20"
                    cy="20"
                    r="16"
                    pathLength="100"
                    strokeDasharray="100"
                    strokeDashoffset={total ? 100 - (100 * done) / total : 100}
                  />
                </svg>
              )}
              <div>
                <h1 className="vox-page-title">Tasks</h1>
                {items && (
                  <div
                    className="text-xs text-muted-foreground"
                    aria-live="polite"
                  >
                    {[
                      total ? `${done} of ${total} done` : "",
                      minutes ? duration(minutes) + " estimated" : "",
                      missing ? missing + " unestimated" : "",
                      review || !total ? review + " to review" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}
              </div>
            </div>
            <label className="relative order-last w-full @min-[36rem]/tasks:order-none @min-[36rem]/tasks:ml-auto @min-[36rem]/tasks:w-52">
              <Search
                aria-hidden
                className="absolute left-2.5 top-2 size-4 text-muted-foreground"
              />
              <Input
                type="search"
                className="pl-8"
                placeholder="Search tasks"
                aria-label="Search tasks"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="flex items-center gap-2">
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={busy || refreshing}
                aria-label="Refresh tasks"
                onClick={async () => {
                  setRefreshing(true);
                  try {
                    await refresh();
                  } finally {
                    setRefreshing(false);
                  }
                }}
              >
                <RefreshCw
                  className={refreshing ? "motion-safe:animate-spin" : ""}
                />
              </Button>
              <Dialog
                open={open}
                onOpenChange={(value) => {
                  if (busy) return;
                  setFailure("");
                  if (value) requestId.current = crypto.randomUUID();
                  setOpen(value);
                }}
              >
                <DialogTrigger asChild>
                  <Button aria-label="New task">
                    <Plus />
                    <span>New task</span>
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>New task</DialogTitle>
                    <DialogDescription>
                      This task will appear in your To do list.
                    </DialogDescription>
                  </DialogHeader>
                  <form
                    className="grid gap-4 text-sm"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const data = new FormData(event.currentTarget);
                      void save({
                        title: String(data.get("title")).trim(),
                        ...(data.get("description")
                          ? {
                              description: String(
                                data.get("description"),
                              ).trim(),
                            }
                          : {}),
                        due: new Date(String(data.get("due"))).toISOString(),
                        request_id: requestId.current,
                      });
                    }}
                  >
                    <label className="grid gap-2">
                      Task
                      <Input
                        name="title"
                        required
                        maxLength={500}
                        pattern=".*\S.*"
                        placeholder="Send the project proposal"
                      />
                    </label>
                    <label className="grid gap-2">
                      Description (optional)
                      <Textarea
                        name="description"
                        maxLength={4000}
                        className="max-h-40"
                        placeholder="Add context or next steps"
                      />
                    </label>
                    <label className="grid gap-2">
                      Deadline
                      <Input name="due" type="datetime-local" required />
                    </label>
                    {failure && <p role="alert">{failure}</p>}
                    <Button type="submit" disabled={busy}>
                      Add task
                    </Button>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          </PageHeader>
          {stale && (
            <p role="alert" className="px-5 text-sm">
              Couldn’t refresh tasks.{" "}
              <Button variant="link" onClick={() => void refresh()}>
                Retry
              </Button>
            </p>
          )}
          {!open && failure && (
            <p role="alert" className="px-5 text-sm">
              {failure}
            </p>
          )}
          <PageBody className="@container px-(--vox-page-inset) pb-5">
            {!matching && !stale && (
              <div aria-hidden className="task-deadlines task-loading" />
            )}
            {matching && (
              <TaskDeadlines
                tasks={matching}
                asOf={asOf}
                filter={filter}
                onFilter={setFilter}
              />
            )}

            <div className="task-board">
              {states.map((state) => {
                const acceptsDrop = destination === state;
                const rows = filtered
                  ?.filter((t) => t.state === state)
                  .sort((a, b) => created(b) - created(a));
                const { icon: Icon, tone, label, empty } = groups[state];
                return (
                  <section
                    key={state}
                    aria-label={label}
                    className="task-group"
                    data-drop={
                      acceptsDrop ? (overTarget ? "over" : "ready") : undefined
                    }
                    onDragOver={(event) => {
                      if (!acceptsDrop) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setOverTarget(true);
                    }}
                    onDragLeave={(event) => {
                      if (
                        acceptsDrop &&
                        !event.currentTarget.contains(
                          event.relatedTarget as Node | null,
                        )
                      )
                        setOverTarget(false);
                    }}
                    onDrop={(event) => {
                      if (!acceptsDrop || !dragged) return;
                      event.preventDefault();
                      dragTask();
                      if (
                        event.dataTransfer.getData("application/x-vox-task") ===
                        dragged.id
                      )
                        void move(dragged, state);
                    }}
                    data-state={state}
                  >
                    <header className="flex items-center gap-2 px-1 py-2">
                      <Icon aria-hidden className={"size-4 " + tone} />
                      <h2 className="vox-section-title">{label}</h2>
                      {rows && (
                        <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                          {rows.length}
                        </span>
                      )}
                      {state === "confirmed" && (
                        <div
                          className="task-grouping"
                          role="group"
                          aria-label="Group to do by"
                        >
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-pressed={!byEffort}
                            onClick={() => setByEffort(false)}
                          >
                            Deadline
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-pressed={byEffort}
                            onClick={() => setByEffort(true)}
                          >
                            Effort
                          </Button>
                        </div>
                      )}
                    </header>
                    {!rows && !stale && (
                      <div
                        role="status"
                        aria-label="Loading tasks"
                        className="my-2 h-28 rounded-xl bg-muted motion-safe:animate-pulse"
                      />
                    )}
                    {rows?.length === 0 && (
                      <p className="task-empty">
                        {search || filter ? "No matching tasks" : empty}
                      </p>
                    )}
                    {rows && (
                      <TaskRows
                        tasks={rows}
                        active={state === "confirmed"}
                        byEffort={byEffort}
                        asOf={asOf}
                        render={(task) => (
                          <TaskCard
                            key={task.id}
                            asOf={asOf}
                            task={task}
                            estimate={(remaining_minutes) =>
                              void save({ remaining_minutes }, task.id)
                            }
                            saving={saving === task.id || moves.has(task.id)}
                            busy={busy || moves.has(task.id)}
                            openMeeting={onOpenMeeting}
                            onDragTask={dragTask}
                            selected={selectedId === task.id}
                            onSelect={(button) => {
                              trigger.current = button;
                              select(
                                selectedId === task.id ? undefined : task.id,
                              );
                            }}
                            move={(next) => void move(task, next)}
                          />
                        )}
                      />
                    )}
                  </section>
                );
              })}
            </div>
          </PageBody>

          <div role="status" className="task-notice">
            {notice}
          </div>
        </PageContainer>
      </CanvasWorkbench>
    </PageContainer>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { List, Archive, Columns3, Search, Plus, RefreshCw } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

import { TaskDeadlines } from "./task-deadlines";
import "./tasks.css";
import { CanvasWorkbench } from "@/components/ui/canvas-panel";
import { TaskDetails } from "./task-details";
import { TaskCard, TaskActions } from "./task-card";
import { groups, origins, type Task } from "./task-model";

const path = "/v1/connector-accounts/tasks";
const states = Object.keys(groups) as Task["state"][];

export function TasksPage({
  onOpenMeeting,
}: {
  onOpenMeeting: (id: string) => void;
}) {
  const [asOf, setAsOf] = useState(Date.now);
  const [items, setItems] = useState<Task[]>();
  const [active, setActive] = useState("board");
  const [selectedId, select] = useState<string>();
  const selected = items?.find((task) => task.id === selectedId);
  const trigger = useRef<HTMLButtonElement | null>(null);
  function closeDetails() {
    select(undefined);
    trigger.current?.focus({ preventScroll: true });
  }
  const board = active === "board";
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
  async function save(body: Record<string, string>, id?: string) {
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
          : body.description !== undefined
            ? "Description saved"
            : body.state === "done"
              ? "Task completed"
              : body.state === "dismissed"
                ? "Suggestion dismissed"
                : items?.some((task) => task.id === id && task.state === "done")
                  ? "Task reopened"
                  : "Added to your To do list",
      );
      if (!id) {
        setFilter("");
        setOpen(false);
        setQuery("");
        if (active === "archive") setActive("board");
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
  const confirmed = items?.filter((t) => t.state === "confirmed").length ?? 0;
  const total = confirmed + done;
  const matching = items?.filter(
    (t) =>
      (active === "archive") ===
        (t.state === "expired" || t.state === "dismissed") &&
      (t.title.toLowerCase().includes(search) ||
        t.description?.toLowerCase().includes(search)),
  );
  const filtered = matching?.filter(
    (t) =>
      !filter ||
      (filter === "overdue"
        ? t.state === "confirmed" && Date.parse(t.due) <= asOf
        : new Date(t.due).toDateString() === filter),
  );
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
              busy={busy}
              onClose={closeDetails}
              onOpenMeeting={onOpenMeeting}
              onSave={(description) => save({ description }, selected.id)}
            >
              {groups[selected.state].action && (
                <TaskActions
                  state={selected.state}
                  busy={busy}
                  saving={saving === selected.id}
                  move={(state) => void save({ state }, selected.id)}
                />
              )}
            </TaskDetails>
          )
        }
      >
        <PageContainer className="vox-canvas-panel @container/tasks tasks-page min-w-0 [grid-area:canvas]">
          <PageHeader>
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
                    {total ? `${done} of ${total} done · ` : ""}
                    {items.filter((t) => t.state === "suggested").length} to
                    review
                  </div>
                )}
              </div>
            </div>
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
          <Tabs
            value={active}
            onValueChange={(next) => {
              if (next === "archive") setFilter("");
              if ((active === "archive") !== (next === "archive"))
                select(undefined);
              setActive(next);
            }}
            className="min-h-0 flex-1 gap-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-(--vox-page-inset) py-4">
              <TabsList aria-label="Task view">
                <TabsTrigger value="board" aria-label="Board">
                  <Columns3 />
                  <span>Board</span>
                </TabsTrigger>
                <TabsTrigger value="list" aria-label="List">
                  <List />
                  <span>List</span>
                </TabsTrigger>
                <TabsTrigger value="archive" aria-label="Archive">
                  <Archive />
                  <span>Archive</span>
                </TabsTrigger>
              </TabsList>
              <label className="relative w-full @min-[36rem]/tasks:w-56">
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
            </div>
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
              {active !== "archive" && !matching && !stale && (
                <div aria-hidden className="task-deadlines task-loading" />
              )}
              {active !== "archive" && matching && (
                <TaskDeadlines
                  tasks={matching}
                  asOf={asOf}
                  filter={filter}
                  onFilter={setFilter}
                />
              )}

              <TabsContent
                value={active}
                key={active}
                className={board ? "task-board" : "task-list"}
              >
                {states
                  .filter(
                    (state) =>
                      (active === "archive") ===
                      (state === "expired" || state === "dismissed"),
                  )
                  .map((state) => {
                    const rows = filtered?.filter((t) => t.state === state);
                    const { icon: Icon, tone, label, empty } = groups[state];
                    return (
                      <section
                        key={state}
                        aria-label={label}
                        className="task-group"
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
                        <ul>
                          {rows?.map((task) => (
                            <TaskCard
                              key={task.id}
                              asOf={asOf}
                              task={task}
                              saving={saving === task.id}
                              busy={busy}
                              openMeeting={onOpenMeeting}
                              selected={selectedId === task.id}
                              onSelect={(button) => {
                                trigger.current = button;
                                select(
                                  selectedId === task.id ? undefined : task.id,
                                );
                              }}
                              move={(next) =>
                                void save({ state: next }, task.id)
                              }
                            />
                          ))}
                        </ul>
                      </section>
                    );
                  })}
              </TabsContent>
            </PageBody>
          </Tabs>
          <div role="status" className="task-notice">
            {notice}
          </div>
        </PageContainer>
      </CanvasWorkbench>
    </PageContainer>
  );
}

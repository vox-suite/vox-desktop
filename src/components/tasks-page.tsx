import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Circle,
  CircleCheck,
  List,
  Archive,
  Columns3,
  Search,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { platform } from "@/platform";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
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

const path = "/v1/connector-accounts/tasks";
const groups = {
  suggested: "Meeting follow-ups and Vox suggestions will appear here.",
  confirmed: "Confirm a suggestion or add a task to get started.",
  done: "Completed tasks will appear here.",
  expired: "No expired suggestions.",
  dismissed: "No dismissed suggestions.",
};
type Status = keyof typeof groups;
type Task = {
  id: string;
  title: string;
  state: Status;
  due: string;
  estimated: boolean;
  origin:
    | "chat"
    | "voice"
    | "day_event"
    | "agent"
    | "manual"
    | "meeting"
    | "meeting_unassigned";
  meeting_id: string | null;
};
const states = Object.keys(groups) as Status[];
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function TasksPage({
  onOpenMeeting,
}: {
  onOpenMeeting: (id: string) => void;
}) {
  const [asOf, setAsOf] = useState(Date.now);
  const [items, setItems] = useState<Task[]>();
  const [active, setActive] = useState("board");
  const board = active === "board";
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [stale, setStale] = useState(false);
  const ticket = useRef(0);
  const requestId = useRef("");
  const refresh = useCallback(async () => {
    const current = ++ticket.current;
    try {
      const data = await platform().http.request<Task[]>({
        method: "GET",
        path,
      });
      if (current === ticket.current) {
        setAsOf(Date.now());
        setItems(data);
        setStale(false);
      }
    } catch {
      if (current === ticket.current) setStale(true);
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
    setBusy(true);
    setFailure("");
    try {
      await platform().http.request({
        method: "POST",
        path: id ? path + "/" + id : path,
        body,
      });
      if (!id) {
        setOpen(false);
        setQuery("");
        if (active === "archive") setActive("board");
      }
    } catch {
      setFailure("Couldn’t save this task. Check the deadline and try again.");
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  return (
    <PageContainer aria-label="Tasks">
      <PageHeader>
        <div className="flex flex-wrap items-center gap-x-3">
          <h1 className="text-lg font-semibold">Tasks</h1>
          {items && (
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {items.filter((t) => t.state === "confirmed").length} open ·{" "}
              {items.filter((t) => t.state === "suggested").length} to review
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={busy}
            aria-label="Refresh tasks"
            onClick={() => void refresh()}
          >
            <RefreshCw />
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
              <Button>
                <Plus />
                New task
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New task</DialogTitle>
                <DialogDescription>
                  Tasks you add are confirmed immediately.
                </DialogDescription>
              </DialogHeader>
              <form
                className="grid gap-4 text-sm"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  void save({
                    title: String(data.get("title")).trim(),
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
        onValueChange={setActive}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
          <TabsList aria-label="Task view">
            <TabsTrigger value="board">
              <Columns3 />
              Board
            </TabsTrigger>
            <TabsTrigger value="list">
              <List />
              List
            </TabsTrigger>
            <TabsTrigger value="archive">
              <Archive />
              Archive
            </TabsTrigger>
          </TabsList>
          <label className="relative w-full sm:w-56">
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
        <PageBody className="@container px-5 pb-5">
          <TabsContent
            value={active}
            key={active}
            className={
              board ? "grid gap-3 @min-[660px]:grid-cols-3" : "grid gap-5"
            }
          >
            {states
              .filter(
                (state) =>
                  (active === "archive") ===
                  (state === "expired" || state === "dismissed"),
              )
              .map((state) => {
                const rows = items?.filter(
                  (t) =>
                    t.state === state &&
                    t.title.toLowerCase().includes(query.trim().toLowerCase()),
                );
                const Icon = icons[state];
                return (
                  <section
                    key={state}
                    aria-label={labels[state]}
                    className={
                      board
                        ? "min-w-0 rounded-2xl border border-border/60 bg-surface p-2.5"
                        : "min-w-0"
                    }
                  >
                    <header className="flex items-center gap-2 px-1 py-2">
                      <Icon aria-hidden className={"size-4 " + tones[state]} />
                      <h2 className="text-sm font-semibold">{labels[state]}</h2>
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
                      <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs leading-5 text-muted-foreground">
                        {query.trim() ? "No matching tasks" : groups[state]}
                      </p>
                    )}
                    <ul
                      className={
                        board
                          ? "grid grid-cols-1 gap-2.5 pt-1"
                          : "divide-y divide-border border-y border-border"
                      }
                    >
                      {rows?.map((task) => (
                        <TaskCard
                          key={task.id}
                          asOf={asOf}
                          task={task}
                          board={board}
                          busy={busy}
                          openMeeting={onOpenMeeting}
                          move={(next) => void save({ state: next }, task.id)}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
          </TabsContent>
        </PageBody>
      </Tabs>
    </PageContainer>
  );
}

const labels = {
  suggested: "Suggested",
  confirmed: "Confirmed",
  done: "Done",
  expired: "Expired",
  dismissed: "Dismissed",
};
const icons = {
  suggested: Sparkles,
  confirmed: Circle,
  done: CircleCheck,
  expired: CalendarClock,
  dismissed: Archive,
};
const tones = {
  suggested: "text-info",
  confirmed: "text-foreground",
  done: "text-success",
  expired: "text-muted-foreground",
  dismissed: "text-muted-foreground",
};

function TaskCard({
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
  const action =
    state === "suggested"
      ? "Confirm"
      : state === "confirmed"
        ? "Mark done"
        : state === "done"
          ? "Reopen"
          : null;
  return (
    <li
      className={
        board
          ? "min-w-0 rounded-xl border border-border bg-surface-raised p-3.5 shadow-sm"
          : "flex flex-wrap items-center justify-between gap-2 py-3 px-1"
      }
    >
      <div className={board ? "" : "min-w-48 flex-1"}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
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
          ) : task.origin === "voice" ? (
            "Voice chat"
          ) : task.origin === "chat" ? (
            "Vox chat"
          ) : task.origin === "day_event" ? (
            "Day review"
          ) : task.origin === "agent" ? (
            "From Vox"
          ) : (
            "Personal"
          )}
          {unclear && (
            <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground">
              Review ownership
            </span>
          )}
        </div>
        <h3
          className={
            "my-2 text-sm font-medium leading-5 [overflow-wrap:anywhere] " +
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
            (board ? "mt-3 border-t border-border pt-2.5" : "")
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
            onClick={() => move(state === "confirmed" ? "done" : "confirmed")}
          >
            {state !== "done" && <Check />}
            {action}
          </Button>
        </div>
      )}
    </li>
  );
}

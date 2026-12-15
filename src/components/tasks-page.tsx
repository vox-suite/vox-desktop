import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Circle,
  CircleCheck,
  ListChecks,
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
  suggested: "Confirm suggestions to keep them after their deadline.",
  confirmed: "Confirmed tasks stay open until you mark them done.",
  done: "Completed tasks can be reopened.",
  expired: "These suggestions passed their deadline without confirmation.",
  dismissed: "Suggestions you chose to skip.",
};
type Status = keyof typeof groups;
type Task = {
  id: string;
  title: string;
  state: Status;
  due: string;
  estimated: boolean;
  origin: "agent" | "manual" | "meeting";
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
  const [items, setItems] = useState<Task[]>();
  const [active, setActive] = useState("suggested");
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
        setActive("confirmed");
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
        <h1 className="text-lg font-semibold">Tasks</h1>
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
      <PageBody>
        <Tabs
          value={active}
          onValueChange={setActive}
          className="mx-auto max-w-4xl gap-0 px-6 py-5"
        >
          <div className="overflow-x-auto border-b border-border pb-0.5">
            <TabsList variant="line" aria-label="Task status">
              {states.map((state) => (
                <TabsTrigger key={state} value={state} className="capitalize">
                  {state}
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {items?.filter((t) => t.state === state).length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {stale && (
            <p role="alert" className="pt-4 text-sm">
              Couldn’t refresh tasks.{" "}
              <Button variant="link" onClick={() => void refresh()}>
                Retry
              </Button>
            </p>
          )}
          {!open && failure && (
            <p role="alert" className="pt-4 text-sm">
              {failure}
            </p>
          )}
          {states.map((state) => {
            const rows = items?.filter((t) => t.state === state);
            const Icon =
              state === "suggested"
                ? Sparkles
                : state === "done"
                  ? CircleCheck
                  : Circle;
            return (
              <TabsContent value={state} key={state}>
                <p className="py-4 text-sm text-muted-foreground">
                  {groups[state]}
                </p>
                {!rows && !stale && (
                  <div
                    aria-label="Loading tasks"
                    role="status"
                    className="grid gap-4"
                  >
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-14 rounded-lg bg-muted motion-safe:animate-pulse"
                      />
                    ))}
                  </div>
                )}
                {rows?.length === 0 && (
                  <div className="flex flex-col items-center gap-3 py-20 text-sm">
                    <ListChecks className="size-7 text-muted-foreground" />
                    <h2 className="font-medium">
                      {state === "done"
                        ? "No completed tasks"
                        : "No " + state + " tasks"}
                    </h2>
                    {state === "suggested" && (
                      <p className="text-muted-foreground">
                        Your meeting follow-ups and suggestions from Vox will
                        appear here.
                      </p>
                    )}
                  </div>
                )}
                <ul className="divide-y divide-border">
                  {rows?.map((task) => {
                    const due = new Date(task.due);
                    const overdue =
                      state === "confirmed" && due.getTime() <= Date.now();
                    return (
                      <li
                        key={task.id}
                        className="flex flex-wrap items-center gap-3 py-4"
                      >
                        <Icon
                          aria-hidden
                          className="mt-0.5 size-4 self-start text-muted-foreground"
                        />
                        <div className="min-w-48 flex-1">
                          <p className="text-sm font-medium leading-5 [overflow-wrap:anywhere]">
                            {task.title}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <time
                              dateTime={task.due}
                              className="inline-flex items-center gap-1"
                            >
                              <CalendarClock className="size-3.5" />
                              {overdue ? "Overdue · " : ""}
                              {dateFormat.format(due)}
                              {task.estimated ? " · Estimated" : ""}
                            </time>
                            {task.meeting_id ? (
                              <Button
                                variant="link"
                                size="xs"
                                className="h-auto p-0 text-xs"
                                onClick={() => onOpenMeeting(task.meeting_id!)}
                              >
                                Open meeting
                                <ArrowUpRight className="size-3" />
                              </Button>
                            ) : task.origin === "agent" ? (
                              "From Vox"
                            ) : (
                              "Added by you"
                            )}
                          </div>
                        </div>
                        {state === "suggested" && (
                          <Button
                            disabled={busy}
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void save({ state: "dismissed" }, task.id)
                            }
                          >
                            Dismiss
                          </Button>
                        )}
                        {["confirmed", "suggested", "done"].includes(state) && (
                          <Button
                            size="sm"
                            variant={
                              state === "suggested" ? "default" : "outline"
                            }
                            disabled={busy}
                            onClick={() =>
                              void save(
                                {
                                  state:
                                    state === "confirmed"
                                      ? "done"
                                      : "confirmed",
                                },
                                task.id,
                              )
                            }
                          >
                            {state !== "done" && <Check />}
                            {state === "confirmed"
                              ? "Mark done"
                              : state === "done"
                                ? "Reopen"
                                : "Confirm"}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </TabsContent>
            );
          })}
        </Tabs>
      </PageBody>
    </PageContainer>
  );
}

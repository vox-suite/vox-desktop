import { useEffect, useState, useContext } from "react";
import {
  ArrowUpRight,
  CalendarCheck,
  AudioLines,
  History,
  Network,
  Sun,
  Moon,
  Sunset,
  Sunrise,
  PhoneOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import { platform } from "@/platform";
import type { MeetingSummary } from "@/features/meetings/types";
import type { Task } from "../task-model";
import type { ShellTab } from "./shell-tabs";
import { ActivityLogs } from "../activity-logs";
import "./home.css";

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const calendar = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "short",
  day: "numeric",
});
const deadline = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function HomeClock({ name }: { name?: string | null }) {
  const foreground = useContext(WindowForegroundContext);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!foreground) return;
    let timer: number;
    function tick() {
      setNow(new Date());
      timer = window.setTimeout(tick, 60000 - (Date.now() % 60000));
    }
    timer = window.setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [foreground]);
  const hour = now.getHours();
  const Icon =
    hour < 5 || hour >= 20
      ? Moon
      : hour < 9
        ? Sunrise
        : hour < 17
          ? Sun
          : Sunset;
  const period =
    hour < 5 || hour >= 17 ? "evening" : hour < 12 ? "morning" : "afternoon";
  const first = name?.trim().split(/\s+/)[0];
  return (
    <div className="home-clock">
      <h1>
        <Icon aria-hidden />
        Good {period}
        {first ? ", " + first : ""}
      </h1>
      <time dateTime={now.toISOString()}>{clock.format(now)}</time>
      <p>{calendar.format(now)}</p>
    </div>
  );
}

type Item = {
  label: string;
  title: string;
  open: () => void;
  icon: typeof History;
  warning?: boolean;
};
function Shortcut({ label, title, open, icon: Icon, warning }: Item) {
  return (
    <button
      className="home-shortcut"
      type="button"
      onClick={open}
      title={title}
    >
      <Icon aria-hidden />
      <span>
        <small
          className={warning ? "text-destructive" : "text-muted-foreground"}
        >
          {label}
        </small>
        <strong>{title}</strong>
      </span>
      <ArrowUpRight aria-hidden />
    </button>
  );
}

type Navigation = {
  navigate: (page: ShellTab) => void;
  openMeeting: (id: string) => void;
};
function Briefing({ navigate, openMeeting }: Navigation) {
  const foreground = useContext(WindowForegroundContext);
  const [asOf, setAsOf] = useState(Date.now);
  const [task, setTask] = useState<Task | null>();
  const [meeting, setMeeting] = useState<MeetingSummary | null>();
  const [failed, setFailed] = useState({ task: false, meeting: false });
  useEffect(() => {
    if (!foreground) return;
    let stopped = false;
    let timer: number;
    async function refresh() {
      const tasks = platform()
        .http.request<Task[]>({
          method: "GET",
          path: "/v1/connector-accounts/tasks",
        })
        .then((rows) => {
          if (stopped) return;
          const next = rows
            .filter((item) => item.state === "confirmed")
            .sort((a, b) => Date.parse(a.due) - Date.parse(b.due))[0];
          setAsOf(Date.now());
          setTask(next ?? null);
          setFailed((prev) => ({ ...prev, task: false }));
        })
        .catch(() => {
          if (!stopped) {
            setTask(null);
            setFailed((prev) => ({ ...prev, task: true }));
          }
        });
      const meetings = platform()
        .meetings?.list(0, 1)
        .then((rows) => {
          if (stopped) return;
          setMeeting(rows[0] ?? null);
          setFailed((prev) => ({ ...prev, meeting: false }));
        })
        .catch(() => {
          if (!stopped) {
            setMeeting(null);
            setFailed((prev) => ({ ...prev, meeting: true }));
          }
        });
      await Promise.all([tasks, meetings]);
      if (!stopped) timer = window.setTimeout(refresh, 60000);
    }
    timer = window.setTimeout(refresh, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [foreground]);
  const overdue = task && Date.parse(task.due) <= asOf;
  return (
    <>
      {task === undefined ? (
        <Skeleton className="home-placeholder" />
      ) : (
        <Shortcut
          icon={CalendarCheck}
          label={
            task
              ? (overdue ? "Overdue · " : "Due ") +
                deadline.format(new Date(task.due))
              : "Tasks"
          }
          warning={!!overdue}
          title={task?.title ?? (failed.task ? "Open tasks" : "No open tasks")}
          open={() => navigate("tasks")}
        />
      )}
      {meeting === undefined && platform().meetings ? (
        <Skeleton className="home-placeholder" />
      ) : (
        <Shortcut
          icon={AudioLines}
          label={
            meeting?.state === "recording"
              ? "Recording"
              : meeting
                ? "Latest meeting"
                : "Meetings"
          }
          title={
            meeting?.title ??
            (failed.meeting ? "Open meetings" : "View meetings")
          }
          open={() =>
            meeting ? openMeeting(meeting.id) : navigate("meetings")
          }
        />
      )}
    </>
  );
}

export function AgentPane({
  name,
  workspace,
  isActive,
  speaking,
  callState,
  callError,
  onToggleCall,
  navigate,
  openMeeting,
}: Navigation & {
  name?: string | null;
  workspace: boolean;
  isActive: boolean;
  speaking: boolean;
  callState: string;
  callError: string;
  onToggleCall: () => void;
}) {
  return (
    <div className="home-overlay">
      <HomeClock name={name} />
      {workspace && <ActivityLogs />}
      {workspace && (isActive || callState === "connecting" || callError) && (
        <div className="home-call" role="status">
          <AudioLines aria-hidden />
          {callError ||
            (isActive
              ? speaking
                ? "Vox is speaking"
                : "Voice session active"
              : "Connecting…")}
          {isActive && (
            <Button
              size="icon-sm"
              variant="destructive"
              aria-label="End voice session"
              onClick={onToggleCall}
            >
              <PhoneOff />
            </Button>
          )}
        </div>
      )}
      <nav className="home-dock" aria-label="Home shortcuts">
        {workspace ? (
          <Briefing navigate={navigate} openMeeting={openMeeting} />
        ) : (
          <Shortcut
            icon={Network}
            title="Connections"
            label="Manage apps"
            open={() => navigate("connections")}
          />
        )}
        <Shortcut
          icon={History}
          title="Timeline"
          label="Your activity"
          open={() => navigate("timeline")}
        />
      </nav>
    </div>
  );
}

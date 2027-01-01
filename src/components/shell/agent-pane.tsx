import { useEffect, useState, useContext } from "react";
import { AudioLines, Sun, Moon, Sunset, Sunrise, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KramButton } from "../kram";
import { HomeSurface } from "./home-surface";
import type { Surface } from "@/features/home/surface";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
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

export function AgentPane({
  name,
  workspace,
  isActive,
  speaking,
  callState,
  callError,
  onToggleCall,
  navigate,
  surface,
}: {
  surface: Surface | null;
  navigate: (page: ShellTab) => void;
  name?: string | null;
  workspace: boolean;
  isActive: boolean;
  speaking: boolean;
  callState: string;
  callError: string;
  onToggleCall: () => void;
}) {
  const { timezone } = useDesktopContext();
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
      {workspace && surface?.kram && <KramButton home />}
      <HomeSurface
        workspace={workspace}
        surface={surface}
        navigate={navigate}
        timezone={timezone}
      />
    </div>
  );
}

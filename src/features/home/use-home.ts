import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { platform } from "@/platform";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import {
  committed,
  reconnected,
  timelineChanged,
} from "@/features/live-events";
import { resolveTimelineFilter } from "@/features/timeline/filters";
import { useWidgets, type Surface, type Totals, type Widgets } from "./surface";

type Snapshot = { key: string; until: number; totals: Totals | null };

function subscribeVisibility(update: () => void) {
  document.addEventListener("visibilitychange", update);
  return () => document.removeEventListener("visibilitychange", update);
}

function isVisible() {
  return !document.hidden;
}

// Finance and Meetings have independent response times and live events. Keep
// only the current view in memory. Do not persist private totals on disk.
function useWidget(
  kind: Exclude<keyof Widgets, "kram">,
  account: string,
  timezone: string,
  visible: boolean,
  foreground: boolean,
) {
  const key = JSON.stringify([account, timezone, kind]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  // A visible Mac window can lack keyboard focus during launch or sign-in.
  // Finish the initial read, then pause refreshes until focus returns.
  const active = visible && (foreground || snapshot?.key !== key);
  const pending = useRef<{ key: string; request: Promise<Totals> } | null>(
    null,
  );
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let reading = false;
    let dirty = false;
    let timer: number | undefined;
    let scheduledAt = Infinity;
    function schedule(delay = 350) {
      const next = Date.now() + delay;
      if (next >= scheduledAt) return;
      scheduledAt = next;
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, delay);
    }
    async function refresh() {
      scheduledAt = Infinity;
      reading = true;
      const today = resolveTimelineFilter({ range: "today", timezone });
      const until = Date.parse(today.endAt);
      const requestKey = key + today.startAt;
      let totals: Totals | null = null;
      try {
        // Reuse a read if focus or the selected tab changed mid-request.
        if (pending.current?.key !== requestKey) {
          const request = platform().http.request<Totals>({
            method: "POST",
            path: "/v1/connector-accounts/home/widgets",
            body: {
              timezone,
              spending: kind === "spending",
              meetings: kind === "meetings",
            },
            timeoutMs: 12000,
          });
          pending.current = { key: requestKey, request };
        }
        const current = pending.current;
        try {
          totals = await current.request;
        } finally {
          if (pending.current === current) pending.current = null;
        }
      } catch {
        // Keep this shortcut usable without affecting the other one.
      }
      if (stopped) return;
      reading = false;
      if (Date.now() >= until) {
        schedule(0);
        return;
      }
      setSnapshot({ key, until, totals });
      const retry =
        !totals ||
        totals[kind === "spending" ? "spending_error" : "meetings_error"];
      schedule(
        Math.min(
          dirty ? 350 : retry ? 300000 : 3600000,
          until - Date.now() + 100,
        ),
      );
      dirty = false;
    }
    const unsubscribe = platform().live.subscribe((event) => {
      if (
        reconnected(event) ||
        committed(event, kind === "spending" ? "finance" : "meetings") ||
        (kind === "spending"
          ? timelineChanged(event)
          : event.type === "meeting_changed")
      ) {
        if (reading) dirty = true;
        else schedule();
      }
    });
    void refresh();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [active, key, kind, timezone]);
  // Expire yesterday's value even if the next request is still in flight.
  useEffect(() => {
    if (!snapshot) return;
    const timer = window.setTimeout(
      () => setSnapshot((value) => (value === snapshot ? undefined : value)),
      Math.max(0, snapshot.until - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [snapshot]);
  return snapshot?.key === key ? snapshot.totals : undefined;
}

export function useHome(
  account: string,
  enabled: boolean,
  selected: boolean,
  foreground: boolean,
): Surface | null {
  const { timezone } = useDesktopContext();
  const { spending, meetings, kram } = useWidgets(account);
  const visible = useSyncExternalStore(subscribeVisibility, isVisible);
  const active = enabled && selected && visible;
  const spendingTotals = useWidget(
    "spending",
    account,
    timezone,
    active && spending,
    foreground,
  );
  const meetingTotals = useWidget(
    "meetings",
    account,
    timezone,
    active && meetings,
    foreground,
  );
  if (!enabled || (!spending && !meetings && !kram)) return null;
  return { spending, meetings, kram, spendingTotals, meetingTotals };
}

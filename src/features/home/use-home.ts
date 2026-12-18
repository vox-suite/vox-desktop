import { useEffect, useState } from "react";
import { platform } from "@/platform";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import {
  committed,
  reconnected,
  timelineChanged,
} from "@/features/live-events";
import { resolveTimelineFilter } from "@/features/timeline/filters";
import { useWidgets, type Surface, type Totals } from "./surface";

export function useHome(
  account: string,
  enabled: boolean,
  foreground: boolean,
) {
  const { timezone } = useDesktopContext();
  const { spending, meetings } = useWidgets(account);
  const key = JSON.stringify([account, timezone, spending, meetings]);
  const [snapshot, setSnapshot] = useState<{ key: string; surface: Surface }>();
  useEffect(() => {
    if (!enabled || !foreground || (!spending && !meetings)) return;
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
      let totals: Totals | null = null;
      try {
        totals = await platform().http.request<Totals>({
          method: "POST",
          path: "/v1/connector-accounts/home/widgets",
          body: { timezone, spending, meetings },
          timeoutMs: 12000,
        });
      } catch {
        // Keep the selected shortcuts usable during an outage.
      }
      if (stopped) return;
      setSnapshot({ key, surface: { spending, meetings, totals } });
      reading = false;
      const midnight = resolveTimelineFilter({
        range: "today",
        timezone,
      }).endAt;
      const retry = !totals || totals.spending_error || totals.meetings_error;
      schedule(
        dirty
          ? 350
          : Math.min(
              retry ? 300000 : 3600000,
              Date.parse(midnight) - Date.now() + 100,
            ),
      );
      dirty = false;
    }
    const unsubscribe = platform().live.subscribe((event) => {
      if (
        reconnected(event) ||
        (spending && (timelineChanged(event) || committed(event, "finance"))) ||
        (meetings &&
          (committed(event, "meetings") || event.type === "meeting_changed"))
      ) {
        if (reading) dirty = true;
        else schedule();
      }
    });
    schedule(0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [enabled, foreground, key, meetings, spending, timezone]);
  if (!enabled || (!spending && !meetings)) return null;
  return snapshot?.key === key ? snapshot.surface : undefined;
}

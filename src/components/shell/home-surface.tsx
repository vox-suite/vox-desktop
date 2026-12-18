import {
  ArrowUpRight,
  CalendarClock,
  Wallet,
  Network,
  History,
} from "lucide-react";
import { desktopStore } from "@/features/desktop-control/store";
import { resolveTimelineFilter } from "@/features/timeline/filters";
import { Skeleton } from "@/components/ui/skeleton";
import type { Surface } from "@/features/home/surface";
import type { ShellTab } from "./shell-tabs";

function duration(seconds: number) {
  if (seconds > 0 && seconds < 60) return "<1 min";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " min";
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}

export function HomeSurface({
  surface,
  workspace,
  navigate,
  timezone,
}: {
  surface?: Surface | null;
  workspace: boolean;
  navigate: (page: ShellTab) => void;
  timezone: string;
}) {
  if (workspace && surface === null) return null;
  const totals = surface?.totals;
  const unlinked =
    totals && !totals.spending_error && totals.spending_minor === null;
  function finance() {
    if (unlinked) return navigate("connections");
    const today = resolveTimelineFilter({ range: "today", timezone });
    desktopStore.patch({
      timeline: { ...today, source: "finance", spendingOnly: false },
    });
    navigate("timeline");
  }
  const spending =
    totals && !totals.spending_error && totals.spending_minor != null
      ? new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: totals.currency,
          minimumFractionDigits: totals.spending_minor % 100 === 0 ? 0 : 2,
        }).format(totals.spending_minor / 100)
      : unlinked
        ? "Connect finance"
        : "Unavailable";
  const time =
    totals && !totals.meetings_error && totals.meeting_seconds != null
      ? duration(totals.meeting_seconds)
      : "Unavailable";
  function tile(
    Icon: typeof Wallet,
    label: string,
    value: string,
    onClick: () => void,
  ) {
    return (
      <button type="button" className="home-shortcut" onClick={onClick}>
        <Icon aria-hidden />
        <span>
          <small className="text-muted-foreground">{label}</small>
          <strong title={value}>{value}</strong>
        </span>
        <ArrowUpRight aria-hidden />
      </button>
    );
  }
  return (
    <nav
      className="home-dock"
      data-layout={workspace ? "row" : undefined}
      aria-label="Home shortcuts"
    >
      {!workspace ? (
        <>
          {tile(Network, "Manage apps", "Connections", () =>
            navigate("connections"),
          )}
          {tile(History, "Your activity", "Timeline", () =>
            navigate("timeline"),
          )}
        </>
      ) : surface ? (
        <>
          {surface.spending && tile(Wallet, "Spent today", spending, finance)}
          {surface.meetings &&
            tile(CalendarClock, "Meeting time today", time, () =>
              navigate("meetings"),
            )}
        </>
      ) : (
        <Skeleton className="home-placeholder" />
      )}
    </nav>
  );
}

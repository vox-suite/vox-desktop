import {
  ArrowUpRight,
  CalendarClock,
  Activity,
  ListChecks,
  History,
  Network,
  AudioLines,
} from "lucide-react";
import { desktopStore } from "@/features/desktop-control/store";
import { resolveTimelineFilter } from "@/features/timeline/filters";
import { BRANDS } from "@/components/connected-apps/brands";
import { sourceLabel } from "@/components/timeline-matrix-model";
import { Skeleton } from "@/components/ui/skeleton";
import type { Highlight, Surface } from "@/features/home/surface";
import type { ShellTab } from "./shell-tabs";

type Navigate = (page: ShellTab) => void;
function describe(
  { measure, value, source, at, title }: Highlight["data"],
  timezone: string,
) {
  const name =
    source === "tasks"
      ? "Tasks"
      : source === "timeline"
        ? "Timeline"
        : sourceLabel(source);
  const n = value.toLocaleString();
  switch (measure) {
    case "next":
      return [
        name +
          " · " +
          new Intl.DateTimeFormat(undefined, {
            weekday: "short",
            hour: "numeric",
            minute: "2-digit",
            timeZone: timezone,
          }).format(new Date(at!)),
        title || "Scheduled event",
      ];
    case "events": {
      const unit =
        source === "spotify"
          ? "play"
          : source === "meetings"
            ? "meeting"
            : "event";
      return [name + " · Today", n + " " + unit + (value === 1 ? "" : "s")];
    }
    case "minutes":
      return [
        name + " · Today",
        value < 60
          ? n + " min"
          : Math.floor(value / 60) + "h " + (value % 60) + "m",
      ];
    case "upcoming":
      return [name + " · Next 24h", n + " upcoming"];
    case "due":
      return [name + " · Next 24h", n + " due"];
    case "suggested":
      return [name, n + " to review"];
    case "overdue":
      return [name, n + " overdue"];
  }
}

function Bars({ bins }: { bins: number[] }) {
  const max = Math.max(...bins);
  return (
    <span
      className="home-bars"
      role="img"
      aria-label={"Events per four hours from midnight, " + bins.join(", ")}
    >
      {bins.map((n, i) => (
        <i
          key={i}
          data-empty={!n}
          style={{ height: Math.max(2, Math.round((24 * n) / max)) }}
        />
      ))}
    </span>
  );
}
function Tile({
  item,
  surface,
  navigate,
  timezone,
}: {
  item: Highlight;
  surface: Surface;
  navigate: Navigate;
  timezone: string;
}) {
  const { as_of: asOf, selected_by } = surface;
  const { component, data } = item;
  const { source, measure } = data;
  const [label, title] = describe(data, timezone);
  const target =
    source === "tasks" || source === "meetings" ? source : "timeline";
  function open() {
    if (target === "timeline") {
      const day = resolveTimelineFilter(
        { range: "today", timezone },
        new Date(asOf),
      );
      const future = measure === "next" || measure === "upcoming";
      desktopStore.patch({
        timeline: {
          ...day,
          source,
          spendingOnly: false,
          startAt: future ? asOf : day.startAt,
          endAt: future
            ? new Date(Date.parse(asOf) + 86400000).toISOString()
            : asOf,
        },
      });
    }
    navigate(target);
  }
  const Icon =
    component === "agenda"
      ? CalendarClock
      : source === "tasks"
        ? ListChecks
        : source === "meetings"
          ? AudioLines
          : (BRANDS[source]?.icon ?? Activity);
  return (
    <button
      className="home-shortcut"
      data-component={component}
      type="button"
      onClick={open}
      title={
        label +
        " · " +
        title +
        "\n" +
        (selected_by === "agent" ? "Selected by Vox" : "Activity summary") +
        " · " +
        new Date(asOf).toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          timeZone: timezone,
        })
      }
    >
      <Icon aria-hidden />
      <span>
        <small className="text-muted-foreground">{label}</small>
        <strong
          className={measure === "overdue" ? "text-destructive" : undefined}
        >
          {title}
        </strong>
      </span>
      {component === "bars" ? (
        <Bars bins={data.bins!} />
      ) : (
        <ArrowUpRight aria-hidden />
      )}
    </button>
  );
}
export function HomeSurface({
  surface,
  workspace,
  navigate,
  timezone,
}: {
  surface?: Surface | null;
  workspace: boolean;
  navigate: Navigate;
  timezone: string;
}) {
  const items = surface?.items;
  return (
    <nav
      className="home-dock"
      data-layout={items?.length ? surface?.layout : undefined}
      aria-label="Home shortcuts"
    >
      {workspace && surface === undefined ? (
        <Skeleton className="home-placeholder" />
      ) : surface && items?.length ? (
        items.map((item) => (
          <Tile
            key={item.data.source + ":" + item.data.measure}
            item={item}
            surface={surface}
            navigate={navigate}
            timezone={timezone}
          />
        ))
      ) : (
        <>
          <button
            type="button"
            className="home-shortcut"
            onClick={() => navigate("connections")}
          >
            <Network aria-hidden />
            <span>
              <small className="text-muted-foreground">Manage apps</small>
              <strong>Connections</strong>
            </span>
            <ArrowUpRight aria-hidden />
          </button>
          <button
            type="button"
            className="home-shortcut"
            onClick={() => navigate("timeline")}
          >
            <History aria-hidden />
            <span>
              <small className="text-muted-foreground">Your activity</small>
              <strong>Timeline</strong>
            </span>
            <ArrowUpRight aria-hidden />
          </button>
        </>
      )}
    </nav>
  );
}

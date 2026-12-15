import { BRANDS } from "@/components/connected-apps/brands";
import type { TimelineEntry, TimelineGroup } from "@/features/timeline/api";
import { dayKey } from "@/features/timeline/day-store";
import { addDays } from "@/lib/span-layout";

export const hour = 3_600_000;
export const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const calendarDay = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});
export const dateOnly = new Set(["day", "month", "year"]);

type Bucket = { start: number; end: number; label: string; name: string };
export type Mark = {
  entry: TimelineEntry;
  start: number;
  end: number;
  source: string;
};
type Lane = {
  groupId: string;
  label: string;
  cells: Map<number, Mark[]>;
  spans: Mark[];
};
export type Scope = "day" | "week" | "month";

function connector(entry: TimelineEntry): string {
  const sources = entry.evidence.map(({ source_type }) => {
    if (source_type === "google_maps") return "maps_timeline";
    if (source_type === "youtube_history") return "youtube";
    if (source_type === "google_takeout") {
      const content = entry.event.content;
      return content && typeof content === "object" && "video_id" in content
        ? "youtube"
        : "maps_timeline";
    }
    return source_type;
  });
  return (
    sources.find((source) => Object.hasOwn(BRANDS, source)) ??
    sources[0] ??
    "manual"
  );
}

const sourceLabels: Record<string, string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  maps_timeline: "Google Maps",
  playstation: "PlayStation",
  spotify: "Spotify",
  youtube: "YouTube",
  devrev: "DevRev",
  github: "GitHub",
  strava: "Strava",
  steam: "Steam",
  swiggy: "Swiggy",
  manual: "Manual",
};

export function sourceLabel(source: string) {
  return sourceLabels[source] ?? source.replaceAll("_", " ");
}

function makeBuckets(days: Date[], scope: Scope): Bucket[] {
  if (scope !== "day") {
    return days.map((date) => ({
      start: date.getTime(),
      end: addDays(date, 1).getTime(),
      label:
        scope === "month" ? String(date.getDate()) : calendarDay.format(date),
      name: calendarDay.format(date),
    }));
  }
  const start = days[0].getTime();
  const end = addDays(days[0], 1).getTime();
  return Array.from({ length: Math.ceil((end - start) / hour) }, (_, index) => {
    const tick = start + index * hour;
    const next = Math.min(tick + hour, end);
    const label = clock.format(tick);
    return {
      start: tick,
      end: next,
      label,
      name: `${label}–${clock.format(next)}`,
    };
  });
}

export function cellSources(marks: Mark[]) {
  const counts = new Map<string, number>();
  for (const { source } of marks)
    counts.set(source, (counts.get(source) ?? 0) + 1);
  return Array.from(counts).sort((a, b) => b[1] - a[1]);
}

export function buildTimelineMatrix(
  days: Date[],
  scope: Scope,
  entries: TimelineEntry[],
  groups: TimelineGroup[],
) {
  const buckets = makeBuckets(days, scope);
  const start = buckets[0].start;
  const end = buckets[buckets.length - 1].end;
  const daysByKey = new Map(days.map((date, index) => [dayKey(date), index]));
  function columnFor(mark: Mark) {
    if (scope !== "day") return daysByKey.get(dayKey(new Date(mark.start)));
    if (dateOnly.has(mark.entry.event.time_precision)) return undefined;
    return Math.floor((mark.start - start) / hour);
  }
  const lanes = new Map<string, Lane>();
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const marks = entries
    .map((entry): Mark => ({
      entry,
      start: Date.parse(entry.event.occurred_at),
      end: entry.event.ended_at ? Date.parse(entry.event.ended_at) : NaN,
      source: connector(entry),
    }))
    .filter((mark) => mark.start >= start && mark.start < end)
    .sort((a, b) => a.start - b.start);
  const withoutTime: Mark[] = [];

  for (const mark of marks) {
    const event = mark.entry.event;
    if (scope === "day" && dateOnly.has(event.time_precision)) {
      withoutTime.push(mark);
      continue;
    }
    const index = columnFor(mark);
    if (index === undefined) continue;
    let lane = lanes.get(event.group_id);
    if (!lane) {
      lane = {
        groupId: event.group_id,
        label: groupsById.get(event.group_id)?.label ?? "Other activity",
        cells: new Map(),
        spans: [],
      };
      lanes.set(event.group_id, lane);
    }
    const cell = lane.cells.get(index) ?? [];
    cell.push(mark);
    lane.cells.set(index, cell);
    if (scope === "day" && mark.end > mark.start) lane.spans.push(mark);
  }

  return {
    buckets,
    start,
    end,
    columnFor,
    lanes: Array.from(lanes.values()).sort(
      (a, b) =>
        (groupsById.get(a.groupId)?.sort_order ?? Infinity) -
          (groupsById.get(b.groupId)?.sort_order ?? Infinity) ||
        a.label.localeCompare(b.label),
    ),
    marks,
    withoutTime,
  };
}

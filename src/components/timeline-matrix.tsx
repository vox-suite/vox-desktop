import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { ArrowDownRight, ArrowUpRight, Circle, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { BrandMark } from "@/components/connected-apps/brand-mark";
import { BRANDS, getBrand } from "@/components/connected-apps/brands";
import type { TimelineEntry, TimelineGroup } from "@/features/timeline/api";
import { dayKey } from "@/features/timeline/day-store";
import type { TimelineFrontier } from "@/hooks/use-timeline-days";
import { addDays } from "@/lib/span-layout";
import { cn } from "@/lib/utils";
import { formatDuration } from "./spans/span-date-utils";
import "./timeline-matrix.css";

const hour = 3_600_000;
const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const calendarDay = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const dateOnly = new Set(["day", "month", "year"]);

type Bucket = { start: number; end: number; label: string; name: string };
type Mark = {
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
type Scope = "day" | "week" | "month";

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

function sourceLabel(source: string) {
  return sourceLabels[source] ?? source.replaceAll("_", " ");
}

function bucketTime(start: number, days: Date[], scope: Scope) {
  return scope === "day"
    ? Math.floor((start - days[0].getTime()) / hour)
    : undefined;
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

function cellSources(marks: Mark[]) {
  const counts = new Map<string, number>();
  for (const { source } of marks)
    counts.set(source, (counts.get(source) ?? 0) + 1);
  return Array.from(counts).sort((a, b) => b[1] - a[1]);
}

function TimelineMark({ source }: { source: string }) {
  if (source === "manual")
    return <Circle aria-hidden className="size-3.5 text-muted-foreground" />;
  return (
    <BrandMark
      brand={getBrand(source)}
      className={cn(
        "timeline-matrix-mark size-5 rounded-sm [&>img]:size-3.5 [&>svg]:size-3.5",
        source === "devrev" && "dark:invert",
      )}
    />
  );
}

export function TimelineMatrix({
  days,
  scope,
  entries,
  groups,
  frontiers,
  totalCount,
  loading,
  unavailable,
  onRetry,
  onOpenDay,
  onSelect,
  onLoadMore,
}: {
  days: Date[];
  scope: Scope;
  entries: TimelineEntry[];
  groups: TimelineGroup[];
  frontiers: TimelineFrontier[];
  totalCount: number | null;
  loading: boolean;
  unavailable: boolean;
  onRetry: () => void;
  onOpenDay: (date: Date) => void;
  onSelect: (entry: TimelineEntry) => void;
  onLoadMore: (day: string) => void;
}) {
  const eventScroll = useRef<HTMLDivElement>(null);
  const pageSentinel = useRef<HTMLDivElement>(null);
  const [entryId, setEntryId] = useState<string | null>(null);
  const [showDateOnly, setShowDateOnly] = useState(false);
  const buckets = useMemo(() => makeBuckets(days, scope), [days, scope]);
  const start = buckets[0].start;
  const end = buckets[buckets.length - 1].end;
  const daysByKey = useMemo(
    () => new Map(days.map((date, index) => [dayKey(date), index])),
    [days],
  );
  const { lanes, marks, withoutTime } = useMemo(() => {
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
      const index =
        bucketTime(mark.start, days, scope) ??
        daysByKey.get(dayKey(new Date(mark.start)));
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
      lanes: Array.from(lanes.values()).sort(
        (a, b) =>
          (groupsById.get(a.groupId)?.sort_order ?? Infinity) -
            (groupsById.get(b.groupId)?.sort_order ?? Infinity) ||
          a.label.localeCompare(b.label),
      ),
      marks,
      withoutTime,
    };
  }, [days, daysByKey, end, entries, groups, scope, start]);

  const active = marks.find((mark) => mark.entry.event.id === entryId);
  const activeGroup = active?.entry.event.group_id;
  const activeColumn =
    active &&
    !(scope === "day" && dateOnly.has(active.entry.event.time_precision))
      ? (bucketTime(active.start, days, scope) ??
        daysByKey.get(dayKey(new Date(active.start))))
      : undefined;
  const activeBucket =
    activeColumn === undefined ? undefined : buckets[activeColumn];
  const activeLane = lanes.find((lane) => lane.groupId === activeGroup);
  const dateOnlyActive =
    scope === "day" && showDateOnly && withoutTime.length > 0;
  const scopedMarks = dateOnlyActive
    ? withoutTime
    : activeColumn !== undefined && activeLane
      ? (activeLane.cells.get(activeColumn) ?? [])
      : marks;
  const more = [...frontiers].reverse().find(({ day, ms }) => {
    if (dateOnlyActive) return day === dayKey(days[0]);
    if (!activeBucket) return true;
    return (
      day === dayKey(new Date(activeBucket.start)) && ms >= activeBucket.start
    );
  });
  // Each day is fetched newest first. Wait for newer pages before displaying
  // earlier days so that subsequent pages append without moving the reader.
  const visibleMarks = scopedMarks
    .filter((mark) => !more || mark.start >= more.ms)
    .reverse();
  const count =
    dateOnlyActive || activeBucket
      ? scopedMarks.length
      : (totalCount ?? marks.length);
  const countText = `${count.toLocaleString()}${more && (dateOnlyActive || activeBucket || totalCount === null) ? "+" : ""}`;
  const moreDay = more?.day;
  useEffect(() => {
    const root = eventScroll.current;
    const target = pageSentinel.current;
    if (
      !root ||
      !target ||
      !moreDay ||
      loading ||
      unavailable ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) onLoadMore(moreDay);
      },
      { root, rootMargin: "0px 0px 120px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [moreDay, more?.ms, marks.length, loading, unavailable, onLoadMore]);

  const progress = (time: number) => {
    if (time >= end) return 1;
    const index = Math.floor((time - start) / hour);
    const bucket = buckets[index];
    return (
      (index + (time - bucket.start) / (bucket.end - bucket.start)) /
      buckets.length
    );
  };
  const sourceLimit = scope === "month" ? 1 : 2;
  const open = (mark: Mark) => {
    setEntryId(mark.entry.event.id);
    onSelect(mark.entry);
  };

  return (
    <div className="timeline-matrix-view">
      <section
        className="timeline-matrix-frame"
        aria-label="Timeline activity matrix"
      >
        <header className="timeline-matrix-toolbar">
          <div>
            <h2>Activity matrix</h2>
            <span className="timeline-matrix-caption">
              {scope === "day"
                ? "Local time · 1 hour per cell"
                : "1 day per cell"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {withoutTime.length > 0 && (
              <Button
                size="xs"
                variant={dateOnlyActive ? "secondary" : "ghost"}
                aria-pressed={dateOnlyActive}
                onClick={() => {
                  setEntryId(null);
                  setShowDateOnly(!dateOnlyActive);
                }}
              >
                Date only · {withoutTime.length}
              </Button>
            )}
            <span className="timeline-matrix-caption">
              {loading
                ? "Updating…"
                : `${(totalCount ?? marks.length).toLocaleString()}${totalCount === null && frontiers.length ? "+" : ""} events`}
            </span>
          </div>
        </header>
        <div
          className="timeline-matrix-scroll"
          tabIndex={0}
          role="region"
          aria-label="Scrollable activity plot"
        >
          <div
            className="timeline-matrix-grid"
            data-scope={scope}
            style={{ "--timeline-columns": buckets.length } as CSSProperties}
          >
            <div className="timeline-matrix-row timeline-matrix-axis">
              <div className="timeline-matrix-columns">
                {buckets.map((bucket, index) =>
                  scope === "day" ? (
                    <span
                      key={bucket.start}
                      className="timeline-matrix-tick"
                      data-active={activeColumn === index}
                    >
                      {bucket.label}
                    </span>
                  ) : (
                    <button
                      type="button"
                      key={bucket.start}
                      className="timeline-matrix-tick"
                      data-active={activeColumn === index}
                      aria-label={`Open ${bucket.name}`}
                      onClick={() => onOpenDay(new Date(bucket.start))}
                    >
                      {bucket.label}
                    </button>
                  ),
                )}
              </div>
            </div>
            {lanes.map((lane) => (
              <div className="timeline-matrix-row" key={lane.groupId}>
                {lanes.length > 1 && (
                  <span className="timeline-matrix-lane-label">
                    {lane.label}
                  </span>
                )}
                <div className="timeline-matrix-columns">
                  {buckets.map((bucket, index) => {
                    const cell = lane.cells.get(index);
                    if (!cell)
                      return (
                        <span
                          key={bucket.start}
                          className="timeline-matrix-cell"
                          aria-hidden
                        />
                      );
                    const sources = cellSources(cell);
                    const tooltip = `${lane.label} · ${bucket.name} · ${sources.map(([source, count]) => `${sourceLabel(source)} ×${count}`).join(", ")}`;
                    return (
                      <button
                        type="button"
                        className="timeline-matrix-cell timeline-matrix-occupied"
                        key={bucket.start}
                        data-density={
                          cell.length >= 6
                            ? "high"
                            : cell.length >= 2
                              ? "medium"
                              : "low"
                        }
                        style={
                          {
                            "--timeline-source": getBrand(sources[0][0]).color,
                          } as CSSProperties
                        }
                        aria-pressed={
                          lane.groupId === activeGroup && index === activeColumn
                        }
                        aria-label={tooltip}
                        title={tooltip}
                        onClick={() => {
                          setShowDateOnly(false);
                          setEntryId(cell[0].entry.event.id);
                        }}
                      >
                        {sources
                          .slice(0, sourceLimit)
                          .map(([source, count]) => (
                            <span
                              key={source}
                              className="timeline-matrix-cell-source"
                            >
                              <TimelineMark source={source} />
                              {count > 1 && (
                                <span className="timeline-matrix-count">
                                  {count > 99 ? "99+" : `×${count}`}
                                </span>
                              )}
                            </span>
                          ))}
                        {sources.length > sourceLimit && (
                          <span className="timeline-matrix-extra">
                            +{sources.length - sourceLimit}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {lane.spans.map((mark) => (
                    <span
                      key={mark.entry.event.id}
                      className="timeline-matrix-duration"
                      data-active={mark.entry.event.id === entryId}
                      aria-hidden
                      style={{
                        left: `${progress(mark.start) * 100}%`,
                        width: `${(progress(Math.min(mark.end, end)) - progress(mark.start)) * 100}%`,
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
            {scope === "day" && active && activeColumn !== undefined && (
              <span
                className="timeline-matrix-crosshair"
                aria-hidden
                style={
                  {
                    "--timeline-position": progress(active.start),
                  } as CSSProperties
                }
              />
            )}
          </div>
          {!lanes.length && (
            <p className="timeline-matrix-empty" role="status">
              {loading ? (
                <>
                  <Loader2
                    aria-hidden
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />{" "}
                  Loading timeline…
                </>
              ) : unavailable ? (
                "Timeline activity is unavailable."
              ) : withoutTime.length ? (
                "These events have a date but no recorded time."
              ) : (
                "No activity in this range."
              )}
            </p>
          )}
        </div>
      </section>
      <section className="timeline-matrix-readout" aria-label="Timeline events">
        <header className="timeline-matrix-toolbar">
          <div>
            <h2>
              {dateOnlyActive
                ? "Date-only events"
                : activeBucket && activeLane
                  ? activeLane.label
                  : "Events"}
            </h2>
            <span className="timeline-matrix-caption">
              {loading && !scopedMarks.length
                ? "Updating…"
                : unavailable && !scopedMarks.length
                  ? "Unavailable"
                  : `${countText} ${count === 1 && !countText.endsWith("+") ? "event" : "events"}`}
            </span>
            {activeBucket && (
              <span className="timeline-matrix-caption">
                {scope === "day" && active
                  ? clock.format(active.start)
                  : activeBucket.name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {scope !== "day" && activeBucket && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => onOpenDay(new Date(activeBucket.start))}
              >
                <ArrowDownRight aria-hidden /> Open day
              </Button>
            )}
            {(active || dateOnlyActive) && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setEntryId(null);
                  setShowDateOnly(false);
                }}
              >
                <X aria-hidden /> All events
              </Button>
            )}
          </div>
        </header>
        <div className="timeline-matrix-events" ref={eventScroll}>
          {visibleMarks.map((mark) => {
            const event = mark.entry.event;
            const hasTime = !dateOnly.has(event.time_precision);
            const duration =
              hasTime && event.ended_at
                ? formatDuration(event.occurred_at, event.ended_at)
                : null;
            return (
              <button
                type="button"
                className="timeline-matrix-event"
                key={event.id}
                data-active={entryId === event.id}
                onClick={() => open(mark)}
              >
                <span className="timeline-matrix-event-time">
                  {scope !== "day" && `${calendarDay.format(mark.start)} · `}
                  {hasTime ? clock.format(mark.start) : "Date only"}
                </span>
                <TimelineMark source={mark.source} />
                <span className="timeline-matrix-event-title">
                  {event.title}
                </span>
                <span className="timeline-matrix-event-source">
                  {sourceLabel(mark.source)}
                  {duration && ` · ${duration}`}
                </span>
                <ArrowUpRight
                  aria-hidden
                  className="size-3.5 text-muted-foreground"
                />
              </button>
            );
          })}
          {moreDay && (
            <div ref={pageSentinel}>
              {loading && (
                <p
                  role="status"
                  className="px-4 py-3 text-xs text-muted-foreground"
                >
                  Loading more events…
                </p>
              )}
              {(unavailable || typeof IntersectionObserver === "undefined") && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loading}
                  className="m-2"
                  onClick={() => onLoadMore(moreDay)}
                >
                  {unavailable ? "Retry loading events" : "Load more events"}
                </Button>
              )}
            </div>
          )}
          {!scopedMarks.length &&
            !moreDay &&
            (loading ? (
              <StateRows label="Loading events…" />
            ) : unavailable ? (
              <WorkspaceState
                error
                title="Couldn’t load events"
                onRetry={onRetry}
              />
            ) : (
              <WorkspaceState
                title="No events to show."
                className="items-start px-4 py-5 text-left"
              />
            ))}
        </div>
      </section>
    </div>
  );
}

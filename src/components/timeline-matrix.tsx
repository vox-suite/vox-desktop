import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { ArrowDownRight, ChevronRight, Circle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { BrandMark } from "@/components/connected-apps/brand-mark";
import { getBrand } from "@/components/connected-apps/brands";
import type {
  TimelineEntry,
  TimelineDaySummary,
} from "@/features/timeline/api";
import { dayKey } from "@/features/timeline/day-store";
import type { TimelineFrontier } from "@/hooks/use-timeline-days";
import { cn } from "@/lib/utils";
import { formatDuration } from "./spans/span-date-utils";
import {
  hour,
  clock,
  calendarDay,
  dateOnly,
  type Scope,
  sourceLabel,
  cellSources,
  buildTimelineMatrix,
} from "./timeline-matrix-model";
import { TimelineActivity } from "./timeline-activity";
import "./timeline-matrix.css";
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
  frontiers,
  totalCount,
  counts,
  selectedId,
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
  frontiers: TimelineFrontier[];
  counts: Map<string, TimelineDaySummary>;
  selectedId?: string;
  totalCount: number | null;
  loading: boolean;
  unavailable: boolean;
  onRetry: () => void;
  onOpenDay: (date: Date) => void;
  onSelect: (entry: TimelineEntry) => void;
  onLoadMore: (day: string) => void;
}) {
  const plot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = plot.current;
    if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return;
    const current = viewport.querySelector<HTMLElement>("[aria-current]");
    if (!current) return;
    const offset =
      current.getBoundingClientRect().left -
      viewport.getBoundingClientRect().left;
    viewport.scrollLeft +=
      offset - (viewport.clientWidth - current.offsetWidth) / 2;
  }, [days, scope]);
  const eventScroll = useRef<HTMLDivElement>(null);
  const pageSentinel = useRef<HTMLDivElement>(null);
  const [showDateOnly, setShowDateOnly] = useState(false);
  const { buckets, start, end, cells, spans, marks, withoutTime } = useMemo(
    () => buildTimelineMatrix(days, scope, entries),
    [days, scope, entries],
  );
  const [chosenSource, setSource] = useState<string | null>(null);
  const [activeColumn, setColumn] = useState<number>();
  const activeBucket =
    activeColumn === undefined ? undefined : buckets[activeColumn];
  const dateOnlyActive =
    scope === "day" && showDateOnly && withoutTime.length > 0;
  const sources = cellSources(marks);
  const source = sources.some(([id]) => id === chosenSource)
    ? chosenSource
    : null;
  const filtered = !!(dateOnlyActive || activeBucket || source);
  const scopedMarks = dateOnlyActive
    ? withoutTime
    : activeColumn !== undefined
      ? cells[activeColumn]
      : source
        ? marks.filter((mark) => mark.source === source)
        : marks;
  const levels = buckets.map((bucket, index) => {
    const summary =
      scope !== "day" && counts.get(dayKey(new Date(bucket.start)));
    if (summary) return summary.count;
    return cells[index].length;
  });
  const clearFilters = () => {
    setSource(null);
    setShowDateOnly(false);
    setColumn(undefined);
    if (eventScroll.current) eventScroll.current.scrollTop = 0;
  };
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
  const count = filtered ? scopedMarks.length : (totalCount ?? marks.length);
  const countText = `${count.toLocaleString()}${more && (filtered || totalCount === null) ? "+" : ""}`;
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
  const today = dayKey(new Date());
  const sourceLimit = scope === "month" ? 1 : scope === "day" ? 2 : 3;
  const toggleColumn = (index: number) => {
    clearFilters();
    if (activeColumn !== index) setColumn(index);
  };
  return (
    <div className="timeline-matrix-view">
      <section
        className="timeline-matrix-frame"
        aria-label="Timeline activity matrix"
      >
        <header className="timeline-matrix-toolbar">
          <div>
            <h2>
              {loading && !marks.length
                ? "Loading activity…"
                : unavailable && !marks.length
                  ? "Activity unavailable"
                  : `${(totalCount ?? marks.length).toLocaleString()}${totalCount === null && frontiers.length ? "+" : ""} ${(totalCount ?? marks.length) === 1 ? "event" : "events"}`}
            </h2>
            {sources.length > 0 && (
              <span className="timeline-matrix-caption">
                {sources.length}
                {frontiers.length ? "+" : ""}{" "}
                {sources.length === 1 ? "source" : "sources"}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {withoutTime.length > 0 && (
              <Button
                size="xs"
                variant={dateOnlyActive ? "secondary" : "ghost"}
                aria-pressed={dateOnlyActive}
                onClick={() => {
                  clearFilters();
                  setShowDateOnly(!dateOnlyActive);
                }}
              >
                Date only · {withoutTime.length}
              </Button>
            )}
          </div>
        </header>
        <div
          ref={plot}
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
            <TimelineActivity
              buckets={buckets}
              counts={levels}
              partialBefore={scope === "day" ? frontiers[0]?.ms : undefined}
              scope={scope}
              active={activeColumn}
              loading={loading && !marks.length}
              onOpenDay={onOpenDay}
              onHour={toggleColumn}
            />
            <div className="timeline-matrix-row">
              <div className="timeline-matrix-columns">
                {buckets.map((bucket, index) => {
                  const cell = cells[index];
                  if (!cell.length)
                    return (
                      <span
                        key={bucket.start}
                        className="timeline-matrix-cell"
                        aria-hidden
                      />
                    );
                  const sources = cellSources(cell);
                  const tooltip = `${bucket.name} · ${sources.map(([source, count]) => `${sourceLabel(source)} ×${count}`).join(", ")}`;
                  return (
                    <button
                      type="button"
                      className="timeline-matrix-cell timeline-matrix-occupied"
                      key={bucket.start}
                      aria-pressed={index === activeColumn}
                      aria-label={tooltip}
                      title={tooltip}
                      onClick={() => toggleColumn(index)}
                    >
                      {sources.slice(0, sourceLimit).map(([source, count]) => (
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
                {spans.map((mark) => (
                  <span
                    key={mark.entry.event.id}
                    className="timeline-matrix-duration"
                    data-active={mark.entry.event.id === selectedId}
                    aria-hidden
                    style={{
                      left: `${progress(mark.start) * 100}%`,
                      width: `${(progress(Math.min(mark.end, end)) - progress(mark.start)) * 100}%`,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
          {marks.length === withoutTime.length && withoutTime.length > 0 && (
            <p className="timeline-matrix-empty" role="status">
              These events have a date but no recorded time.
            </p>
          )}
        </div>
      </section>
      <section className="timeline-matrix-readout" aria-label="Timeline events">
        <header className="timeline-feed-tools">
          {filtered && !source ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="vox-section-title">
                {dateOnlyActive ? "Date only" : "Activity"}
              </h2>
              {activeBucket && (
                <span className="timeline-matrix-caption">
                  {activeBucket.name}
                </span>
              )}
              <span className="timeline-matrix-caption">
                {countText} {countText === "1" ? "event" : "events"}
              </span>
            </div>
          ) : (
            <div
              className="timeline-sources"
              role="group"
              aria-label="Filter by source"
            >
              <button
                type="button"
                aria-pressed={!source}
                onClick={clearFilters}
              >
                All activity
              </button>
              {sources.map(([name]) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={source === name}
                  onClick={() => {
                    clearFilters();
                    if (source !== name) setSource(name);
                  }}
                >
                  <TimelineMark source={name} />
                  {sourceLabel(name)}
                  {source === name && <span>{countText}</span>}
                </button>
              ))}
            </div>
          )}
          {filtered && !source && (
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
              <Button size="xs" variant="ghost" onClick={clearFilters}>
                <X aria-hidden /> All events
              </Button>
            </div>
          )}
        </header>
        <div className="timeline-matrix-events" ref={eventScroll}>
          {visibleMarks.map((mark, index) => {
            const event = mark.entry.event;
            const hasTime = !dateOnly.has(event.time_precision);
            const duration =
              hasTime && event.ended_at
                ? formatDuration(event.occurred_at, event.ended_at)
                : null;
            const date = new Date(mark.start);
            const first =
              index === 0 ||
              dayKey(date) !== dayKey(new Date(visibleMarks[index - 1].start));
            return (
              <Fragment key={event.id}>
                {first && (
                  <h3 className="timeline-day-heading">
                    {dayKey(date) === today ? "Today · " : ""}
                    {calendarDay.format(date)}
                  </h3>
                )}
                <button
                  type="button"
                  className="timeline-matrix-event"
                  data-active={selectedId === event.id}
                  onClick={() => onSelect(mark.entry)}
                  title={event.title}
                >
                  <span className="timeline-matrix-event-time">
                    {hasTime ? clock.format(mark.start) : "Date only"}
                  </span>
                  <span className="timeline-node">
                    <TimelineMark source={mark.source} />
                  </span>
                  <span className="timeline-copy">
                    <span className="timeline-matrix-event-title">
                      {event.title}
                    </span>
                    {event.summary && event.summary !== event.title && (
                      <span className="timeline-summary">{event.summary}</span>
                    )}
                  </span>
                  <span className="timeline-meta">
                    {sourceLabel(mark.source)}
                    {duration && <span>{duration}</span>}
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-3.5 text-muted-foreground"
                  />
                </button>
              </Fragment>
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

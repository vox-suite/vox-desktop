import { useDesktopContext } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageContainer, PageBody } from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { AddTimelineEntryDialog } from "@/components/timeline-entry-dialogs";
import { TimelineMatrix } from "@/components/timeline-matrix";
import { CanvasWorkbench } from "@/components/ui/canvas-panel";
import { TimelineEntryPanel } from "@/components/timeline-entry-panel";
import { PlanningTimeline } from "@/components/planning-timeline";
import { SpanMonthCounts } from "@/components/span-month-counts";
import { daysFrom } from "@/lib/span-format";
import type { DateRange } from "react-day-picker";
import {
  addDays,
  addMonths,
  monthGridDays,
  startOfDay,
  startOfMonth,
} from "@/lib/span-layout";
import type { Span } from "@/features/spans/types";
import {
  TIMELINE_PAGE_SIZE,
  timelineApi,
  type TimelineEntry,
  type TimelineGroup,
  type TimelineEventType,
} from "@/features/timeline/api";
import { timelineDays } from "@/features/timeline/day-store";
import { loadMoreDay, useTimelineDays } from "@/hooks/use-timeline-days";
import { TimelineHeader, type ViewMode } from "./spans";

const loadMoreTimelineDay = (day: string) => loadMoreDay("", day);

function toSpan(entry: TimelineEntry, groups: TimelineGroup[]): Span {
  const { event: e, evidence } = entry;
  return {
    id: e.id,
    user_id: e.user_id,
    title: e.title,
    notes: e.summary ?? "",
    category: groups.find((g) => g.id === e.group_id)?.value ?? "personal",
    start_at: e.occurred_at,
    end_at: e.ended_at ?? null,
    due_at: null,
    completed_at: null,
    status: "done",
    priority: 0,
    data: {
      ...(typeof e.content === "object" && e.content ? e.content : {}),
      time_precision: e.time_precision,
    },
    schema_id: e.event_type_id,
    schema_color_token: null,
    schema_icon_token: null,
    parent_id: null,
    source: evidence[0]?.source_type ?? "timeline",
    source_event_id: null,
    source_ref: evidence[0]?.source_id ?? null,
    execution_type: null,
    execution_result: null,
    collection_ids: [],
    version: e.revision,
    created_at: e.created_at,
    updated_at: e.updated_at,
  };
}

export function TimelineView() {
  const voiceFilter = useDesktopContext().timeline;
  const [adding, setAdding] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [mode, setMode] = useState<ViewMode>("day");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [range, setRange] = useState<DateRange | null>(null);
  const [groups, setGroups] = useState<TimelineGroup[]>([]);
  const [types, setTypes] = useState<TimelineEventType[]>([]);
  const [selected, setSelected] = useState<TimelineEntry | null>(null);
  const [metaError, setMetaError] = useState("");

  const customRange = !!(range?.from && range.to);
  const days = useMemo(() => {
    if (range?.from && range.to)
      return daysFrom(
        range.from,
        Math.min(
          31,
          Math.round(
            (startOfDay(range.to).getTime() -
              startOfDay(range.from).getTime()) /
              864e5,
          ) + 1,
        ),
      );
    if (mode === "day") return [anchor];
    if (mode === "month") return monthGridDays(anchor);
    return daysFrom(anchor, 7);
  }, [anchor, mode, range]);

  const monthView = mode === "month" && !customRange;
  const store = useTimelineDays(days, "", !voiceFilter, monthView);

  useEffect(() => {
    let active = true;
    timelineApi
      .groups()
      .then((g) => {
        if (active) setGroups(g);
      })
      .catch((e: unknown) => {
        if (active) setMetaError(String(e));
      });
    timelineApi
      .types()
      .then((t) => {
        if (active) setTypes(t);
      })
      .catch((e: unknown) => {
        if (active) setMetaError(String(e));
      });
    return () => {
      active = false;
    };
  }, []);

  const [voiceEntries, setVoiceEntries] = useState<TimelineEntry[]>([]);
  const [voiceCursor, setVoiceCursor] = useState<string | null>(null);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const voiceTicket = useRef(0);
  const voiceQuery = useMemo(
    () =>
      voiceFilter && {
        start_at: voiceFilter.startAt,
        end_at: voiceFilter.endAt,
        spending_only: voiceFilter.spendingOnly || undefined,
        merchant: voiceFilter.merchant,
        category: voiceFilter.category,
        limit: TIMELINE_PAGE_SIZE,
      },
    [voiceFilter],
  );
  useEffect(() => {
    if (!voiceQuery) return;
    const current = ++voiceTicket.current;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setVoiceLoading(true);
      setVoiceError("");
      setVoiceEntries([]);
      setVoiceCursor(null);
      try {
        const page = await timelineApi.query(voiceQuery);
        if (active) {
          setVoiceEntries(page.events);
          setVoiceCursor(page.next_cursor ?? null);
        }
      } catch (error) {
        if (active) setVoiceError(String(error));
      } finally {
        if (active) setVoiceLoading(false);
      }
    });
    return () => {
      active = false;
      if (voiceTicket.current === current) voiceTicket.current = current + 1;
    };
  }, [voiceQuery, refresh]);
  async function voiceMore() {
    if (!voiceCursor || voiceLoading || !voiceQuery) return;
    const current = voiceTicket.current;
    setVoiceLoading(true);
    try {
      const page = await timelineApi.query({
        ...voiceQuery,
        cursor: voiceCursor,
      });
      if (voiceTicket.current === current) {
        setVoiceEntries((all) => [...all, ...page.events]);
        setVoiceCursor(page.next_cursor ?? null);
      }
    } catch (e) {
      if (voiceTicket.current === current) setVoiceError(String(e));
    } finally {
      if (voiceTicket.current === current) setVoiceLoading(false);
    }
  }

  const entries = voiceFilter ? voiceEntries : store.entries;
  const loading = voiceFilter
    ? voiceLoading
    : store.loading || store.countsLoading;
  const error = metaError || (voiceFilter ? voiceError : store.error);
  const spans = useMemo(
    () => entries.map((entry) => toSpan(entry, groups)),
    [entries, groups],
  );
  const reload = () =>
    voiceFilter ? setRefresh((n) => n + 1) : timelineDays.invalidate();
  const opener = useRef<HTMLButtonElement | null>(null);
  const closePanel = () => {
    setSelected(null);
    opener.current?.focus({ preventScroll: true });
  };
  const changed = () => {
    timelineDays.invalidate();
    setRefresh((n) => n + 1);
    setSelected((current) =>
      current?.event.id === selected?.event.id ? null : current,
    );
  };
  const openDay = (date: Date) => {
    setMode("day");
    setRange(null);
    setAnchor(startOfDay(date));
  };
  const totalCount = store.countsReady
    ? Array.from(store.counts.values()).reduce(
        (total, summary) => total + summary.count,
        0,
      )
    : null;
  const select = (span: Span) =>
    setSelected(entries.find((e) => e.event.id === span.id) ?? null);

  return (
    <PageContainer className="bg-sidebar">
      <CanvasWorkbench
        id="timeline-entry-panel"
        widthKey="vox.timeline.inspector-width"
        resizeLabel="Resize event details"
        panel={
          selected && (
            <TimelineEntryPanel
              key={selected.event.id}
              entry={selected}
              types={types}
              onClose={closePanel}
              onChanged={changed}
            />
          )
        }
      >
        <section
          aria-label="Timeline"
          className="vox-canvas-panel relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface [grid-area:canvas]"
          onClickCapture={(event) => {
            const button =
              event.target instanceof Element && event.target.closest("button");
            if (button instanceof HTMLButtonElement) opener.current = button;
          }}
        >
          <TimelineHeader
            range={range}
            onRangeChange={(next) => {
              setRange(next);
              if (next?.from) {
                setAnchor(startOfDay(next.from));
                setMode(
                  next.to &&
                    startOfDay(next.to).getTime() !==
                      startOfDay(next.from).getTime()
                    ? "week"
                    : "day",
                );
              }
            }}
            anchor={anchor}
            days={mode === "day" && !customRange ? [anchor] : days}
            mode={mode}
            eventCount={
              !voiceFilter && mode !== "day" && !customRange ? totalCount : null
            }
            loading={loading}
            onReload={reload}
            onAdd={() => setAdding(true)}
            onModeChange={(next) => {
              setRange(null);
              setMode(next);
              setAnchor((date) =>
                next === "month"
                  ? startOfMonth(date)
                  : next === "week"
                    ? addDays(date, -date.getDay())
                    : date,
              );
            }}
            onPrev={() => {
              if (range) setRange(null);
              setAnchor((date) =>
                mode === "month"
                  ? addMonths(date, -1)
                  : addDays(date, mode === "week" ? -7 : -1),
              );
            }}
            onNext={() => {
              if (range) setRange(null);
              setAnchor((date) =>
                mode === "month"
                  ? addMonths(date, 1)
                  : addDays(date, mode === "week" ? 7 : 1),
              );
            }}
          />
          {error && (
            <p role="alert" className="px-6 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          <PageBody scroll={false} className="flex flex-col">
            {voiceFilter ? (
              <div className="overflow-auto p-6">
                <div className="mb-4 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {voiceFilter.spendingOnly ? "Spending" : "Entries"} ·{" "}
                    {voiceFilter.startAt && voiceFilter.endAt
                      ? `${new Date(voiceFilter.startAt).toLocaleDateString()} – ${new Date(voiceFilter.endAt).toLocaleDateString()} · ${voiceFilter.timezone}`
                      : "All time"}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => desktopStore.patch({ timeline: null })}
                  >
                    Clear selection
                  </Button>
                </div>
                {voiceLoading && !voiceEntries.length ? (
                  <div
                    role="status"
                    aria-label="Loading entries"
                    className="flex h-32 items-center justify-center gap-2 text-sm text-muted-foreground"
                  >
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin motion-reduce:animate-none"
                    />
                    Loading entries…
                  </div>
                ) : voiceEntries.length ? (
                  voiceEntries.map((entry) => (
                    <button
                      key={entry.event.id}
                      onClick={() => setSelected(entry)}
                      className="flex w-full justify-between border-b border-border py-4 text-left text-sm"
                    >
                      <span>
                        {entry.event.title}
                        {entry.event.summary && (
                          <span className="block text-xs text-muted-foreground">
                            {entry.event.summary}
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {new Date(entry.event.occurred_at).toLocaleString()}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No matching entries.
                  </p>
                )}
                {voiceCursor && (
                  <Button
                    variant="ghost"
                    disabled={voiceLoading}
                    onClick={() => void voiceMore()}
                  >
                    Load more entries
                  </Button>
                )}
              </div>
            ) : monthView ? (
              <SpanMonthCounts
                anchorDate={anchor}
                counts={store.counts}
                spans={spans}
                onSelectSpan={select}
                loading={store.countsLoading && store.counts.size === 0}
                onSelectDay={openDay}
              />
            ) : mode === "day" || customRange ? (
              <TimelineMatrix
                days={days}
                scope={days.length === 1 ? "day" : "week"}
                entries={store.entries}
                totalCount={totalCount}
                groups={groups}
                loading={loading}
                unavailable={!!error}
                frontiers={store.frontiers}
                onOpenDay={openDay}
                onSelect={setSelected}
                onLoadMore={loadMoreTimelineDay}
              />
            ) : (
              <PlanningTimeline
                key={days[0].getTime()}
                days={days}
                spans={spans}
                loading={loading}
                unavailable={!!error}
                onSelect={select}
                frontiers={store.frontiers}
                onLoadMore={loadMoreTimelineDay}
              />
            )}
          </PageBody>
        </section>
      </CanvasWorkbench>
      <AddTimelineEntryDialog
        open={adding}
        types={types}
        groups={groups}
        onClose={() => setAdding(false)}
        onCreated={changed}
      />
    </PageContainer>
  );
}

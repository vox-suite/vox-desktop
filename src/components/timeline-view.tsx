import { useDesktopContext } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageContainer, PageBody } from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { CircleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { sourceLabel } from "./timeline-matrix-model";
import { TimelineMatrix } from "@/components/timeline-matrix";
import { CanvasWorkbench } from "@/components/ui/canvas-panel";
import { TimelineEntryPanel } from "@/components/timeline-entry-panel";
import { daysFrom } from "@/lib/span-format";
import type { DateRange } from "react-day-picker";
import {
  addDays,
  addMonths,
  startOfDay,
  startOfMonth,
} from "@/lib/span-layout";
import {
  TIMELINE_PAGE_SIZE,
  timelineApi,
  type TimelineEntry,
  type TimelineEventType,
} from "@/features/timeline/api";
import { dayKey, timelineDays } from "@/features/timeline/day-store";
import { loadMoreDay, useTimelineDays } from "@/hooks/use-timeline-days";
import { TimelineHeader, type ViewMode } from "./spans";

const loadMoreTimelineDay = (day: string) => loadMoreDay("", day);

export function TimelineView({
  onOpenMeeting,
}: { onOpenMeeting?: (id: string) => void } = {}) {
  const voiceFilter = useDesktopContext().timeline;
  const [refresh, setRefresh] = useState(0);
  const [mode, setMode] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [range, setRange] = useState<DateRange | null>(null);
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
    if (mode === "month") {
      const start = startOfMonth(anchor);
      const monthLength = addDays(addMonths(start, 1), -1).getDate();
      return daysFrom(start, monthLength);
    }
    return daysFrom(addDays(anchor, -anchor.getDay()), 7);
  }, [anchor, mode, range]);

  const scope = days.length === 1 ? "day" : customRange ? "week" : mode;
  const store = useTimelineDays(days, "", !voiceFilter);

  useEffect(() => {
    let active = true;
    void timelineApi.types().then(
      (types) => {
        if (!active) return;
        setTypes(types);
        setMetaError("");
      },
      () => {
        if (active) setMetaError("Some event details are unavailable.");
      },
    );
    return () => {
      active = false;
    };
  }, [refresh]);

  const [voiceEntries, setVoiceEntries] = useState<TimelineEntry[]>([]);
  const [voiceCursor, setVoiceCursor] = useState<string | null>(null);
  const [voiceLoading, setVoiceLoading] = useState(Boolean(voiceFilter));
  const [voiceError, setVoiceError] = useState("");
  const voiceTicket = useRef(0);
  const voiceQuery = useMemo(
    () =>
      voiceFilter && {
        source: voiceFilter.source,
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
    setVoiceError("");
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

  const loading = voiceFilter
    ? voiceLoading
    : store.loading || store.countsLoading;
  const error = voiceFilter ? voiceError : store.error;
  const hasEntries = voiceFilter
    ? voiceEntries.length > 0
    : store.entries.length > 0;
  const reload = () => {
    setRefresh((n) => n + 1);
    if (!voiceFilter) timelineDays.invalidate();
  };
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
              onOpenMeeting={onOpenMeeting}
            />
          )
        }
      >
        <section
          aria-label="Timeline"
          className="vox-canvas-panel @container/timeline relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface [grid-area:canvas]"
          onClickCapture={(event) => {
            const button =
              event.target instanceof Element && event.target.closest("button");
            if (button instanceof HTMLButtonElement) opener.current = button;
          }}
        >
          <TimelineHeader
            onToday={() => {
              if (voiceFilter) desktopStore.patch({ timeline: null });
              openDay(new Date());
            }}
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
            loading={loading}
            onReload={reload}
            onModeChange={(next) => {
              setRange(null);
              setMode(next);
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
          {(metaError || (error && hasEntries)) && (
            <Alert className="mx-3 mt-2 w-auto">
              <CircleAlert aria-hidden />
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                {error && hasEntries
                  ? "Couldn’t refresh all activity. Showing available events."
                  : metaError}
                <Button
                  size="xs"
                  variant="outline"
                  disabled={loading}
                  onClick={reload}
                >
                  Try again
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <PageBody scroll={false} className="flex flex-col">
            {voiceFilter ? (
              <div className="overflow-auto p-6">
                <div className="mb-4 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {voiceFilter.source ? sourceLabel(voiceFilter.source) : voiceFilter.spendingOnly ? "Spending" : "Entries"} ·{" "}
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
                  <StateRows
                    label="Loading entries…"
                    className="rounded-lg border border-border"
                  />
                ) : voiceError && !voiceEntries.length ? (
                  <WorkspaceState
                    error
                    title="Couldn’t load entries"
                    onRetry={reload}
                  />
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
                  <WorkspaceState
                    title="No matching entries"
                    description="Clear the selection to see all activity."
                  />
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
            ) : (
              <TimelineMatrix
                key={scope + dayKey(days[0]) + days.length}
                counts={store.counts}
                selectedId={selected?.event.id}
                days={days}
                scope={scope}
                entries={store.entries}
                totalCount={totalCount}
                loading={loading}
                unavailable={!!error}
                onRetry={reload}
                frontiers={store.frontiers}
                onOpenDay={openDay}
                onSelect={setSelected}
                onLoadMore={loadMoreTimelineDay}
              />
            )}
          </PageBody>
        </section>
      </CanvasWorkbench>
    </PageContainer>
  );
}

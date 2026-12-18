import { useDesktopContext } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageContainer, PageBody } from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { CircleAlert, RotateCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { sourceLabel } from "./timeline-matrix-model";
import { TimelineMatrix } from "@/components/timeline-matrix";
import { CanvasWorkbench } from "@/components/ui/canvas-panel";
import { TimelineEntryPanel } from "@/components/timeline-entry-panel";
import { WorkspacePage } from "./workspace-page";
import { useDateFilter } from "./use-date-filter";
import {
  TIMELINE_PAGE_SIZE,
  timelineApi,
  type TimelineEntry,
  type TimelineEventType,
} from "@/features/timeline/api";
import { dayKey, timelineDays } from "@/features/timeline/day-store";
import { loadMoreDay, useTimelineDays } from "@/hooks/use-timeline-days";
const loadMoreTimelineDay = (day: string) => loadMoreDay("", day);

export function TimelineView({
  onOpenMeeting,
}: { onOpenMeeting?: (id: string) => void } = {}) {
  const voiceFilter = useDesktopContext().timeline;
  const [refresh, setRefresh] = useState(0);
  const filter = useDateFilter("week", new Date());
  const { days, mode, custom } = filter;
  const [types, setTypes] = useState<TimelineEventType[]>([]);
  const [selected, setSelected] = useState<TimelineEntry | null>(null);
  const [metaError, setMetaError] = useState("");

  const scope =
    days.length === 1 ? "day" : custom || mode === "all" ? "week" : mode;
  const store = useTimelineDays(days, "", !voiceFilter);
  const epoch = timelineDays.epoch;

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
  }, [voiceQuery, refresh, epoch]);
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
    filter.select("day", date);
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
        <WorkspacePage
          aria-label="Timeline"
          className="vox-canvas-panel @container/timeline [grid-area:canvas]"
          dates={{
            title: "Timeline",
            filter,
            onToday: () => {
              if (voiceFilter) desktopStore.patch({ timeline: null });
            },
          }}
          actions={
            <Button
              variant="ghost"
              size="icon"
              onClick={reload}
              disabled={loading}
              title="Refresh"
              aria-label="Refresh"
            >
              <RotateCw
                className={loading ? "motion-safe:animate-spin" : undefined}
              />
            </Button>
          }
          onClickCapture={(event) => {
            const button =
              event.target instanceof Element && event.target.closest("button");
            if (button instanceof HTMLButtonElement) opener.current = button;
          }}
        >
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
                    {voiceFilter.source
                      ? sourceLabel(voiceFilter.source)
                      : voiceFilter.spendingOnly
                        ? "Spending"
                        : "Entries"}{" "}
                    ·{" "}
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
        </WorkspacePage>
      </CanvasWorkbench>
    </PageContainer>
  );
}

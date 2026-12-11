import { useDesktopContext } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageContainer, PageBody } from "@/components/ui/page-container";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { AddTimelineEntryDialog, TimelineEntryDialog } from "@/components/timeline-entry-dialogs";
import { TimelineMatrix } from "@/components/timeline-matrix";
import { daysFrom } from "@/lib/span-format";
import type { DateRange } from "react-day-picker";
import { addDays, addMonths, startOfDay, startOfMonth } from "@/lib/span-layout";
import type { Collection } from "@/features/spans/types";
import { TIMELINE_PAGE_SIZE, timelineApi, type TimelineEntry, type TimelineGroup, type TimelineEventType } from "@/features/timeline/api";
import { timelineDays } from "@/features/timeline/day-store";
import { loadMoreDay, useTimelineDays } from "@/hooks/use-timeline-days";
import { TimelineHeader, type ViewMode } from "./spans";

const loadMoreTimelineDay = (day: string) => loadMoreDay("", day);

export function TimelineView({ onBack }: { collection?: Collection | null; collections: Collection[]; onBack?: () => void; onCollapse?: () => void }) {
  const voiceContext = useDesktopContext().timeline;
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
      return daysFrom(range.from, Math.min(31, Math.round((startOfDay(range.to).getTime() - startOfDay(range.from).getTime()) / 864e5) + 1));
    if (mode === "day") return [anchor];
    if (mode === "month") {
      const lastDay = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
      return daysFrom(startOfMonth(anchor), lastDay);
    }
    return daysFrom(anchor, 7);
  }, [anchor, mode, range]);

  const store = useTimelineDays(days, "", !voiceContext, mode === "month" && !customRange);

  useEffect(() => {
    let active = true;
    timelineApi.groups()
      .then((g) => { if (active) setGroups(g); })
      .catch((e: unknown) => { if (active) setMetaError(String(e)); });
    timelineApi.types()
      .then((t) => { if (active) setTypes(t); })
      .catch((e: unknown) => { if (active) setMetaError(String(e)); });
    return () => { active = false; };
  }, []);

  const [voiceEntries, setVoiceEntries] = useState<TimelineEntry[]>([]);
  const [voiceCursor, setVoiceCursor] = useState<string | null>(null);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const voiceTicket = useRef(0);
  const voiceStart = voiceContext?.startAt ?? null;
  const voiceEnd = voiceContext?.endAt ?? null;
  const spending = { spending_only: voiceContext?.spendingOnly || undefined, merchant: voiceContext?.merchant, category: voiceContext?.category };
  useEffect(() => {
    if (!voiceContext) return;
    const current = ++voiceTicket.current;
    setVoiceLoading(true); setVoiceError(""); setVoiceEntries([]); setVoiceCursor(null);
    timelineApi.query({ start_at: voiceStart, end_at: voiceEnd, limit: TIMELINE_PAGE_SIZE, ...spending })
      .then((page) => { if (voiceTicket.current === current) { setVoiceEntries(page.events); setVoiceCursor(page.next_cursor ?? null); } })
      .catch((e: unknown) => { if (voiceTicket.current === current) setVoiceError(String(e)); })
      .finally(() => { if (voiceTicket.current === current) setVoiceLoading(false); });
    return () => { voiceTicket.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceContext, voiceStart, voiceEnd, refresh]);
  async function voiceMore() {
    if (!voiceCursor || voiceLoading) return;
    const current = voiceTicket.current;
    setVoiceLoading(true);
    try {
      const page = await timelineApi.query({ start_at: voiceStart, end_at: voiceEnd, cursor: voiceCursor, limit: TIMELINE_PAGE_SIZE, ...spending });
      if (voiceTicket.current === current) { setVoiceEntries((all) => [...all, ...page.events]); setVoiceCursor(page.next_cursor ?? null); }
    } catch (e) {
      if (voiceTicket.current === current) setVoiceError(String(e));
    } finally {
      if (voiceTicket.current === current) setVoiceLoading(false);
    }
  }

  const loading = voiceContext ? voiceLoading : store.loading || store.countsLoading;
  const error = metaError || (voiceContext ? voiceError : store.error);
  const reload = () => (voiceContext ? setRefresh((n) => n + 1) : timelineDays.invalidate());
  const changed = () => { timelineDays.invalidate(); setRefresh((n) => n + 1); setSelected(null); };
  const clearSelection = () => desktopStore.patch({ timeline: null });
  const openDay = (date: Date) => {
    setRange(null);
    setAnchor(startOfDay(date));
    setMode("day");
  };

  return <PageContainer className="bg-[var(--canvas-surface)]"><TimelineHeader range={range} onRangeChange={(next) => { setRange(next); if (next?.from) { setAnchor(startOfDay(next.from)); setMode(next.to && startOfDay(next.to).getTime() !== startOfDay(next.from).getTime() ? "week" : "day"); } }} anchor={anchor} days={mode === "day" && !customRange ? [anchor] : days} mode={mode} onBack={onBack} loading={loading} onReload={reload} onAdd={() => setAdding(true)}
    onModeChange={(next) => { setRange(null); setMode(next); setAnchor((date) => next === "month" ? startOfMonth(date) : next === "week" ? addDays(date, -date.getDay()) : date); }}
    onPrev={() => { if (range) setRange(null); setAnchor((date) => mode === "month" ? addMonths(date, -1) : addDays(date, mode === "week" ? -7 : -1)); }}
    onNext={() => { if (range) setRange(null); setAnchor((date) => mode === "month" ? addMonths(date, 1) : addDays(date, mode === "week" ? 7 : 1)); }} />
    {error && <p role="alert" className="px-6 py-2 text-xs text-destructive">{error}</p>}
    <PageBody scroll={false} className="flex flex-col">
      {voiceContext ? <div className="overflow-auto p-6"><div className="mb-4 flex items-center justify-between"><span className="text-xs text-muted-foreground">{voiceContext.spendingOnly ? "Spending" : "Entries"} · {voiceStart && voiceEnd ? `${new Date(voiceStart).toLocaleDateString()} – ${new Date(voiceEnd).toLocaleDateString()} · ${voiceContext.timezone}` : "All time"}</span><Button variant="ghost" size="sm" onClick={clearSelection}>Clear selection</Button></div>{(voiceLoading && !voiceEntries.length) ? <div role="status" aria-label="Searching timeline" className="flex h-32 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />Loading entries…</div> : voiceEntries.length ? voiceEntries.map(entry => <button key={entry.event.id} onClick={() => setSelected(entry)} className="flex w-full justify-between border-b border-border py-4 text-left text-sm"><span>{entry.event.title}{entry.event.summary && <span className="block text-xs text-muted-foreground">{entry.event.summary}</span>}</span><span className="text-xs text-muted-foreground">{new Date(entry.event.occurred_at).toLocaleString()}</span></button>) : <p className="text-sm text-muted-foreground">No matching entries.</p>}{voiceCursor && <Button variant="ghost" disabled={voiceLoading} onClick={() => void voiceMore()}>Load more entries</Button>}</div>
        : <TimelineMatrix
            days={days}
            scope={days.length === 1 ? "day" : customRange ? "week" : mode}
            entries={store.entries}
            totalCount={store.countsReady ? Array.from(store.counts.values()).reduce((total, summary) => total + summary.count, 0) : null}
            groups={groups}
            loading={loading}
            unavailable={!!error}
            frontiers={store.frontiers}
            onOpenDay={openDay}
            onSelect={setSelected}
            onLoadMore={loadMoreTimelineDay}
          />}
    </PageBody>
    <TimelineEntryDialog entry={selected} types={types} onClose={() => setSelected(null)} onChanged={changed} />
    <AddTimelineEntryDialog open={adding} types={types} groups={groups} onClose={() => setAdding(false)} onCreated={changed} />
  </PageContainer>;
}

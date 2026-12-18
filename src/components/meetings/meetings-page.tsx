import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Search,
  AudioLines,
} from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { format, startOfMonth, startOfISOWeek, subDays } from "date-fns";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IconTile } from "@/components/ui/icon-tile";
import { PageContainer, PageBody } from "@/components/ui/page-container";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { meetingLibrary } from "@/features/meetings/api";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import { platform } from "@/platform";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import type { MeetingSummary } from "@/features/meetings/types";
import { MeetingDiscovery } from "./meeting-discovery";
import { MeetingDetail } from "./meeting-detail";
import "./meetings.css";
import { MeetingGrid, type CalendarView } from "./meeting-grid";

const processingLabel = {
  transcribing: "Transcribing",
  retrying_transcription: "Retry scheduled",
  queued_transcription: "Queued",
  saving: "Saving",
  failed: "Needs attention",
  awaiting_transcription: "Audio ready",
  preparing_recap: "Preparing recap",
} as const;

function calendarDay(key: string) {
  return new Date(key + "T12:00:00");
}

function MeetingStatus({ meeting }: { meeting: MeetingSummary }) {
  if (meeting.state === "recording")
    return <span className="meeting-live">Recording</span>;
  if (meeting.processing)
    return (
      <span className="meeting-list-status" data-stage={meeting.processing}>
        {meeting.processing === "retrying_transcription" &&
        meeting.transcription_retry_ms
          ? "Retry at " +
            new Date(meeting.transcription_retry_ms).toLocaleTimeString(
              undefined,
              { hour: "numeric", minute: "2-digit" },
            )
          : processingLabel[meeting.processing]}
      </span>
    );
  if (
    meeting.state === "failed" ||
    meeting.state === "interrupted" ||
    meeting.state === "partial"
  )
    return (
      <span className="meeting-list-status" data-stage="warning">
        {meeting.state === "failed"
          ? "Needs attention"
          : meeting.state === "partial"
            ? "Partial"
            : "Interrupted"}
      </span>
    );
  return null;
}

function MeetingDetailLoading() {
  return (
    <div role="status" className="meeting-reading-column w-full py-6 sm:py-8">
      <span className="sr-only">Opening meeting…</span>
      <div aria-hidden className="space-y-4">
        <Skeleton className="h-7 w-2/3 max-w-72 motion-reduce:animate-none" />
        <Skeleton className="h-3 w-32 motion-reduce:animate-none" />
        <div className="flex gap-4 border-b border-border pb-3 pt-2">
          <Skeleton className="h-4 w-16 motion-reduce:animate-none" />
          <Skeleton className="h-4 w-20 motion-reduce:animate-none" />
        </div>
        <Skeleton className="h-24 w-full motion-reduce:animate-none" />
      </div>
    </div>
  );
}

export function MeetingsPage({
  accountId,
  navigation = false,
  onOpenSettings,
}: {
  accountId: string;
  navigation?: boolean;
  onOpenSettings?: () => void;
}) {
  const foreground = useContext(WindowForegroundContext);
  const { timezone } = useDesktopContext();
  const library = meetingLibrary(accountId);
  const state = useSyncExternalStore(library.subscribe, library.snapshot);
  const [search, setSearch] = useState(state.search);
  const [view, setView] = useState<CalendarView>(
    state.search ? "Agenda" : "Week",
  );
  const [cursor, setCursor] = useState<Date>();
  const [month, setMonth] = useState<Date>();
  const [day, setDay] = useState<Date>();
  const [calendarOpen, setCalendarOpen] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(
      () => void library.setSearch(search.trim()),
      200,
    );
    return () => window.clearTimeout(timer);
  }, [library, search]);
  const items = useMemo(() => {
    const merged = new Map(state.items.map((meeting) => [meeting.id, meeting]));
    for (const pending of state.pending) {
      if (
        state.search &&
        !pending.title
          .toLocaleLowerCase()
          .includes(state.search.toLocaleLowerCase())
      )
        continue;
      const saved = merged.get(pending.id);
      if (
        !saved ||
        (pending.revision >= saved.revision &&
          pending.processing &&
          !saved.has_recap)
      ) {
        merged.set(pending.id, pending);
      }
    }
    return [...merged.values()].sort(
      (a, b) => b.created_ms - a.created_ms || b.id.localeCompare(a.id),
    );
  }, [state.items, state.pending, state.search]);
  const nextPage = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const dates = useMemo(() => {
    // Calendar dates are wall-clock days in the workspace, independent of the OS zone.
    const date = new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const time = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    });
    const groups = new Map<string, MeetingSummary[]>();
    for (const meeting of items) {
      const key = date.format(meeting.created_ms);
      const group = groups.get(key) ?? [];
      group.push(meeting);
      groups.set(key, group);
    }
    return { groups, date, time };
  }, [items, timezone]);
  const today = dates.date.format(new Date());
  const latest = dates.groups.keys().next().value ?? today;
  const visibleMonth = month ?? startOfMonth(calendarDay(latest));
  const scope = day
    ? format(day, "yyyy-MM-dd")
    : month
      ? format(month, "yyyy-MM")
      : "";
  const groups = [...dates.groups].filter(([key]) => key.startsWith(scope));
  const anchor = cursor ?? calendarDay(latest);
  const oldest = state.items.at(-1);
  const needsOlder =
    state.hasMore &&
    !!oldest &&
    dates.date.format(oldest.created_ms) >=
      format(
        view === "Week"
          ? subDays(startOfISOWeek(anchor), 1)
          : view === "Month"
            ? startOfMonth(anchor)
            : visibleMonth,
        "yyyy-MM-dd",
      );
  const canPage = view === "Agenda" && state.hasMore && (!scope || needsOlder);
  function chooseDate(value?: Date, wholeMonth = false) {
    setCursor(value);
    setMonth(value && startOfMonth(value));
    setDay(wholeMonth ? undefined : value);
    if (!wholeMonth) setCalendarOpen(false);
    if (rail.current) rail.current.scrollTop = 0;
  }
  useEffect(() => {
    if (needsOlder && !state.selectedId && !state.listLoading && !state.error)
      void library.loadMore();
  }, [library, needsOlder, state.selectedId, state.listLoading, state.error]);
  useEffect(() => {
    const target = nextPage.current;
    if (
      !target ||
      state.listLoading ||
      state.error ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void library.loadMore();
      },
      { root: rail.current, rootMargin: "120px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [library, state.listLoading, canPage, state.error, state.selectedId]);
  useEffect(() => {
    const refresh = (id?: string) => {
      if (document.hidden) return;
      void library.refresh();
      if (!id || library.snapshot().selectedId === id)
        void library.reloadSelected();
    };
    const onFocus = () => refresh();
    refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const stopLive = platform().live.subscribe((event) => {
      if (event.type === "meeting_changed" && typeof event.id === "string")
        refresh(event.id);
      if (event.type === "canvas_stream" && event.connected === true) refresh();
    });
    void platform()
      .meetings?.onChanged?.((id) => {
        if (!disposed) refresh(id);
      })
      .then((remove) => {
        if (disposed) remove();
        else unlisten = remove;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
      stopLive();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [library]);

  const navigationToggle = navigation && (
    <SidebarTrigger className="md:hidden" />
  );

  return (
    <PageContainer
      className="meetings-page no-drag"
      data-motion={foreground}
      aria-label="Meeting library"
    >
      <h1 className="sr-only">Meetings</h1>
      {state.notice && (
        <p
          role="status"
          className="border-b px-6 py-2 text-xs text-muted-foreground"
        >
          {state.notice}
        </p>
      )}
      <PageBody scroll={false}>
        {!state.selectedId && !items.length && !state.loaded ? (
          <div className="p-6">
            <StateRows label="Loading meetings…" />
          </div>
        ) : !state.selectedId &&
          !items.length &&
          state.error &&
          !state.search ? (
          <div className="flex h-full flex-col p-3">
            {navigationToggle}
            <WorkspaceState
              className="flex-1"
              error
              title="Couldn’t load meetings"
              description="Your meeting library is temporarily unavailable."
              onRetry={() => void library.refresh()}
            />
          </div>
        ) : !state.selectedId &&
          !items.length &&
          !state.search &&
          !state.listLoading ? (
          <div className="flex h-full flex-col p-3">
            {navigationToggle}
            <div className="flex flex-1 flex-col items-center justify-center">
              <WorkspaceState
                artwork={
                  <IconTile>
                    <CalendarDays />
                  </IconTile>
                }
                title="No recordings yet"
                description="Record a call to keep its transcript here."
              />
              {onOpenSettings && (
                <Button variant="outline" onClick={onOpenSettings}>
                  Automatic recording settings
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div
            className="meeting-library-layout"
            data-detail-open={!!state.selectedId}
          >
            <div className="meeting-browser">
              <header className="meeting-list-toolbar">
                {navigationToggle}
                <span aria-hidden="true" className="vox-page-title mr-auto">
                  Meetings
                </span>
                <div
                  className="meeting-calendar-switch h-9"
                  role="group"
                  aria-label="Calendar view"
                >
                  {(["Week", "Month", "Agenda"] as const).map((mode) => (
                    <button
                      key={mode}
                      aria-pressed={view === mode}
                      onClick={() => {
                        if (mode === view) return;
                        if (mode === "Agenda") chooseDate(cursor, true);
                        setView(mode);
                      }}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                <div className="meeting-list-search relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    className="h-9 pl-9"
                    type="search"
                    aria-label="Search meetings"
                    placeholder="Search meetings"
                    value={search}
                    maxLength={200}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setView("Agenda");
                      chooseDate();
                    }}
                  />
                </div>
                <MeetingDiscovery
                  timezone={timezone}
                  onOpen={(id, at) => {
                    void library.select(id, at);
                  }}
                />
              </header>
              {view !== "Agenda" ? (
                <>
                  <MeetingGrid
                    view={view}
                    today={calendarDay(today)}
                    groups={dates.groups}
                    time={dates.time}
                    anchor={anchor}
                    onMove={setCursor}
                    hidden={!!state.selectedId}
                    onDay={(value) => {
                      chooseDate(value);
                      setView("Agenda");
                    }}
                    onOpen={(id) => void library.select(id)}
                    loading={state.listLoading || (needsOlder && !state.error)}
                    status={(meeting) => <MeetingStatus meeting={meeting} />}
                  />
                  {state.error && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        void (state.hasMore
                          ? library.loadMore()
                          : library.refresh())
                      }
                    >
                      Retry loading meetings
                    </Button>
                  )}
                </>
              ) : (
                <div className="meeting-browser-body">
                  <aside
                    aria-label="Meeting calendar"
                    className="meeting-calendar"
                    data-open={calendarOpen}
                  >
                    <div className="meeting-calendar-links">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={!scope}
                        onClick={() => chooseDate()}
                      >
                        All meetings
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={scope === today}
                        onClick={() => chooseDate(calendarDay(today))}
                      >
                        Today
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="calendar-toggle"
                        aria-expanded={calendarOpen}
                        onClick={() => setCalendarOpen(!calendarOpen)}
                      >
                        <CalendarDays aria-hidden />
                        {format(visibleMonth, "MMM yyyy")}
                      </Button>
                    </div>
                    <Calendar
                      mode="single"
                      month={visibleMonth}
                      onMonthChange={(value) => chooseDate(value, true)}
                      today={calendarDay(today)}
                      selected={day}
                      onSelect={(value) =>
                        chooseDate(value ?? visibleMonth, !value)
                      }
                      showOutsideDays={false}
                      weekStartsOn={1}
                      modifiers={{
                        recorded: (value) =>
                          dates.groups.has(format(value, "yyyy-MM-dd")),
                      }}
                      modifiersClassNames={{ recorded: "meeting-day-recorded" }}
                      labels={{
                        labelDayButton: (value) => {
                          const count = dates.groups.get(
                            format(value, "yyyy-MM-dd"),
                          )?.length;
                          return (
                            format(value, "EEEE, MMMM d, yyyy") +
                            (count
                              ? `, ${count} meeting${count === 1 ? "" : "s"}`
                              : "")
                          );
                        },
                      }}
                    />
                  </aside>
                  <nav
                    ref={rail}
                    className="meeting-list"
                    aria-label="Saved meetings"
                  >
                    {!groups.length &&
                      !state.error &&
                      !state.listLoading &&
                      !needsOlder && (
                        <p
                          className="px-2 py-6 text-sm text-muted-foreground"
                          role="status"
                        >
                          {state.search
                            ? "No matching meetings"
                            : day
                              ? "No meetings on " + format(day, "MMMM d, yyyy")
                              : "No meetings in " +
                                format(visibleMonth, "MMMM yyyy")}
                        </p>
                      )}
                    {groups.map(([key, meetings]) => {
                      const date = calendarDay(key);
                      const label = format(date, "EEEE, MMMM d, yyyy");
                      return (
                        <section
                          key={key}
                          className="meeting-list-group"
                          aria-label={label}
                        >
                          <h2 className="meeting-list-date">
                            <span>
                              {key === today ? "Today" : format(date, "EEEE")}
                            </span>
                            <span>
                              {format(
                                date,
                                key.slice(0, 4) === today.slice(0, 4)
                                  ? "MMMM d"
                                  : "MMMM d, yyyy",
                              )}
                            </span>
                          </h2>
                          <ul>
                            {meetings.map((meeting) => (
                              <li key={meeting.id}>
                                <Button
                                  variant="ghost"
                                  className="meeting-list-item h-auto w-full text-left"
                                  onClick={() =>
                                    void library.select(meeting.id)
                                  }
                                >
                                  <time
                                    className="meeting-list-time"
                                    dateTime={new Date(
                                      meeting.created_ms,
                                    ).toISOString()}
                                  >
                                    {dates.time.format(meeting.created_ms)}
                                  </time>
                                  <span className="meeting-marker">
                                    <AudioLines aria-hidden />
                                  </span>
                                  <span className="min-w-0">
                                    <span className="line-clamp-2 whitespace-normal wrap-anywhere">
                                      {meeting.title}
                                    </span>
                                    <MeetingStatus meeting={meeting} />
                                  </span>
                                  <ChevronRight
                                    aria-hidden
                                    className="text-muted-foreground"
                                  />
                                </Button>
                              </li>
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                    {state.listLoading && (
                      <StateRows label="Loading meetings…" count={2} />
                    )}
                    {state.error ? (
                      <WorkspaceState
                        error
                        className="py-5"
                        title="Couldn’t load more meetings"
                        onRetry={() =>
                          void (state.hasMore
                            ? library.loadMore()
                            : library.refresh())
                        }
                      />
                    ) : (
                      canPage &&
                      (typeof IntersectionObserver === "undefined" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={state.listLoading}
                          onClick={() => void library.loadMore()}
                        >
                          Load more meetings
                        </Button>
                      ) : (
                        <div ref={nextPage} aria-hidden className="h-px" />
                      ))
                    )}
                  </nav>
                </div>
              )}
            </div>
            <section
              className="meeting-detail"
              aria-label="Meeting detail"
              aria-busy={state.detailLoading}
            >
              {(!state.detail || state.detailLoading) && state.selectedId && (
                <Button
                  className="meeting-back m-3 self-start"
                  variant="ghost"
                  size="icon"
                  aria-label="Back to meetings"
                  onClick={() => library.deselect()}
                >
                  <ArrowLeft aria-hidden />
                </Button>
              )}
              {state.detailLoading ? (
                <MeetingDetailLoading />
              ) : state.detail ? (
                <MeetingDetail
                  key={state.detail.id}
                  library={library}
                  state={state}
                  timezone={timezone}
                  accountId={accountId}
                />
              ) : state.detailError ? (
                <WorkspaceState
                  className="flex-1"
                  error
                  title="Couldn’t open this meeting"
                  description="Try opening the recording again."
                  onRetry={() => void library.reloadSelected()}
                />
              ) : null}
            </section>
          </div>
        )}
      </PageBody>
    </PageContainer>
  );
}

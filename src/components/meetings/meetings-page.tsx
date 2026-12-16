import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowLeft, AudioLines, CalendarDays, Search } from "lucide-react";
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

const processingLabel = {
  transcribing: "Transcribing",
  retrying_transcription: "Retry scheduled",
  queued_transcription: "Queued",
  saving: "Saving",
  failed: "Needs attention",
  awaiting_transcription: "Audio ready",
  preparing_recap: "Preparing recap",
} as const;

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
  return (
    <span
      className="meeting-list-status"
      data-stage={meeting.has_recap ? "ready" : "saved"}
    >
      {meeting.has_recap
        ? "Recap ready"
        : meeting.has_transcript
          ? "Transcript"
          : "Saved"}
    </span>
  );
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
  const initialSelection = useRef(false);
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
  useEffect(() => {
    if (initialSelection.current || !state.loaded || state.listLoading) return;
    initialSelection.current = true;
    if (
      state.selectedId ||
      state.search ||
      !window.matchMedia("(min-width: 880px)").matches
    )
      return;
    const newest =
      items.find(
        (item) =>
          item.processing === "failed" ||
          item.processing === "retrying_transcription",
      ) ??
      items.find((item) => item.has_recap && !item.processing) ??
      items.find((item) => item.has_transcript && !item.processing);
    if (newest) void library.select(newest.id);
  }, [
    items,
    library,
    state.loaded,
    state.listLoading,
    state.search,
    state.selectedId,
  ]);
  const nextPage = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const dates = useMemo(() => {
    const month = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
      timeZone: timezone,
    });
    const day = new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      timeZone: timezone,
    });
    const now = new Date();
    const today = day.format(now);
    const currentMonth = month.format(now);
    const time = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    });
    const groups = new Map<string, typeof items>();
    for (const meeting of items) {
      const label = month.format(meeting.created_ms);
      const meetings = groups.get(label) ?? [];
      meetings.push(meeting);
      groups.set(label, meetings);
    }
    return { groups, day, today, currentMonth, time };
  }, [items, timezone]);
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
  }, [library, state.listLoading, state.hasMore, state.error]);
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
        {!items.length && !state.loaded ? (
          <div className="meeting-library-layout" data-detail-open={false}>
            <div className="meeting-list">
              <div className="meeting-list-toolbar">
                <div className="flex items-center gap-2">
                  {navigationToggle}
                  <span aria-hidden="true" className="vox-page-title mr-auto">
                    Meetings
                  </span>
                  <Skeleton className="h-7 w-20 motion-reduce:animate-none" />
                </div>
                <Skeleton className="h-9 w-full motion-reduce:animate-none" />
              </div>
              <StateRows label="Loading meetings…" />
            </div>
            <div className="meeting-detail">
              <MeetingDetailLoading />
            </div>
          </div>
        ) : !items.length && state.error && !state.search ? (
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
        ) : !items.length && !state.search && !state.listLoading ? (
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
            <nav
              ref={rail}
              className="meeting-list"
              aria-label="Saved meetings"
            >
              <div className="meeting-list-toolbar">
                <div className="flex flex-wrap items-center gap-2">
                  {navigationToggle}
                  <span aria-hidden="true" className="vox-page-title mr-auto">
                    Meetings
                  </span>
                  <MeetingDiscovery
                    timezone={timezone}
                    onOpen={(id, at) => {
                      setSearch("");
                      void library.select(id, at);
                    }}
                  />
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
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
              </div>
              {!items.length && !state.error && !state.listLoading && (
                <p
                  className="px-2 py-3 text-sm text-muted-foreground"
                  role="status"
                >
                  No matching meetings
                </p>
              )}
              {[...dates.groups].map(([date, meetings]) => (
                <section
                  key={date}
                  className="meeting-list-group"
                  aria-label={date}
                >
                  <h2 className="meeting-list-date">{date}</h2>
                  <ul className="space-y-1">
                    {meetings.map((meeting) => (
                      <li key={meeting.id}>
                        <Button
                          variant="ghost"
                          title={`${meeting.title} · ${dates.day.format(meeting.created_ms)}, ${dates.time.format(meeting.created_ms)}`}
                          className="meeting-list-item h-auto w-full py-2.5 ps-2.5 pe-1.5 text-left"
                          aria-current={
                            meeting.id === state.selectedId ? "true" : undefined
                          }
                          onClick={() => void library.select(meeting.id)}
                        >
                          <span className="col-span-full line-clamp-2 min-w-0 text-sm leading-5 whitespace-normal wrap-anywhere">
                            {meeting.title}
                          </span>
                          <time
                            className="meeting-list-time"
                            dateTime={new Date(
                              meeting.created_ms,
                            ).toISOString()}
                          >
                            {dates.day.format(meeting.created_ms) ===
                              dates.today && date === dates.currentMonth
                              ? dates.time.format(meeting.created_ms)
                              : dates.day.format(meeting.created_ms)}
                          </time>
                          <MeetingStatus meeting={meeting} />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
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
                state.hasMore &&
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
            <section
              className="meeting-detail"
              aria-label="Meeting detail"
              aria-busy={state.detailLoading}
            >
              {!state.detail && state.selectedId && (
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
              ) : (
                <WorkspaceState
                  className="flex-1"
                  artwork={
                    <IconTile>
                      <AudioLines />
                    </IconTile>
                  }
                  title="Select a meeting"
                  description="Open a recording to read its summary and transcript."
                />
              )}
            </section>
          </div>
        )}
      </PageBody>
    </PageContainer>
  );
}

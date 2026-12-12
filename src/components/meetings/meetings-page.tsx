import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { ArrowLeft, AudioLines, CalendarDays } from "lucide-react";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import {
  PageContainer,
  PageHeader,
  PageBody,
} from "@/components/ui/page-container";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { meetingLibrary } from "@/features/meetings/api";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import { platform } from "@/platform";
import { MeetingDetail } from "./meeting-detail";
import "./meetings.css";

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
  subjectName,
}: {
  accountId: string;
  navigation?: boolean;
  subjectName?: string | null;
}) {
  const { timezone } = useDesktopContext();
  const library = meetingLibrary(accountId);
  const state = useSyncExternalStore(library.subscribe, library.snapshot);
  const items = useMemo(() => {
    const merged = new Map(state.items.map((meeting) => [meeting.id, meeting]));
    for (const pending of state.pending) {
      const saved = merged.get(pending.id);
      if (
        !saved ||
        (pending.revision >= saved.revision && !saved.has_transcript)
      ) {
        merged.set(pending.id, pending);
      }
    }
    return [...merged.values()].sort(
      (a, b) => b.created_ms - a.created_ms || b.id.localeCompare(a.id),
    );
  }, [state.items, state.pending]);
  const nextPage = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const dates = useMemo(() => {
    const day = new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: timezone,
    });
    const time = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    });
    const groups = new Map<string, typeof items>();
    for (const meeting of items) {
      const label = day.format(meeting.created_ms);
      const meetings = groups.get(label) ?? [];
      meetings.push(meeting);
      groups.set(label, meetings);
    }
    return { groups, time };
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
    void library.refresh();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void platform()
      .meetings?.onChanged?.((id) => {
        if (disposed) return;
        void library.refresh();
        if (library.snapshot().selectedId === id) void library.reloadSelected();
      })
      .then((remove) => {
        if (disposed) remove();
        else unlisten = remove;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [library]);

  return (
    <PageContainer
      className="meetings-page no-drag"
      aria-label="Meeting library"
    >
      <PageHeader className="h-16 px-6">
        <div className="flex min-w-0 items-center gap-2">
          {navigation && <SidebarTrigger className="md:hidden" />}
          <h1 className="text-lg font-semibold tracking-tight">Meetings</h1>
        </div>
      </PageHeader>
      {state.notice && (
        <p
          role="status"
          className="border-b px-6 py-2 text-xs text-muted-foreground"
        >
          {state.notice}
        </p>
      )}
      <PageBody scroll={false}>
        {!items.length && (!state.loaded || state.listLoading) ? (
          <div className="meeting-library-layout" data-detail-open={false}>
            <div className="meeting-list">
              <StateRows label="Loading meetings…" />
            </div>
            <div className="meeting-detail">
              <MeetingDetailLoading />
            </div>
          </div>
        ) : !items.length && state.error ? (
          <WorkspaceState
            className="h-full"
            error
            title="Couldn’t load meetings"
            description="Your meeting library is temporarily unavailable."
            onRetry={() => void library.refresh()}
          />
        ) : !items.length ? (
          <WorkspaceState
            className="h-full"
            artwork={
              <IconTile>
                <CalendarDays />
              </IconTile>
            }
            title="No recordings yet"
            description="Turn on automatic recording in Settings. Finished calls appear here."
          />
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
              {[...dates.groups].map(([date, meetings]) => (
                <section
                  key={date}
                  className="meeting-list-day"
                  aria-label={date}
                >
                  <h2 className="px-2 pb-2 text-xs font-medium text-muted-foreground">
                    {date}
                  </h2>
                  <ul className="space-y-1">
                    {meetings.map((meeting) => (
                      <li key={meeting.id}>
                        <Button
                          variant="ghost"
                          title={meeting.title}
                          className="meeting-list-item h-auto w-full justify-start gap-3 px-2.5 py-2 text-left"
                          aria-current={
                            meeting.id === state.selectedId ? "true" : undefined
                          }
                          onClick={() => void library.select(meeting.id)}
                        >
                          <IconTile>
                            <AudioLines aria-hidden />
                          </IconTile>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">
                              {meeting.title}
                            </span>
                            <time
                              className="mt-0.5 block font-mono text-xs font-normal text-muted-foreground"
                              dateTime={new Date(
                                meeting.created_ms,
                              ).toISOString()}
                            >
                              {dates.time.format(meeting.created_ms)}
                            </time>
                          </span>
                          {meeting.processing && (
                            <Badge variant="secondary">
                              {meeting.processing === "transcribing"
                                ? "Transcribing"
                                : meeting.processing === "saving"
                                  ? "Saving"
                                  : "Transcription failed"}
                            </Badge>
                          )}
                          {meeting.state === "recording" && (
                            <Badge variant="secondary">Recording</Badge>
                          )}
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
                  subjectName={subjectName}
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

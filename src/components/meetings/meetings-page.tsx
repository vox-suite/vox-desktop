import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { ArrowLeft, AudioLines, CalendarDays } from "lucide-react";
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

function MeetingsEmpty({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="meetings-empty">
      <IconTile>
        <CalendarDays aria-hidden />
      </IconTile>
      <h2 className="text-sm font-medium">{title}</h2>
      <p className="max-w-xs text-sm text-muted-foreground">{description}</p>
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
  const items = state.items;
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
    if (!target || state.listLoading || state.error) return;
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
      .meetings?.onSummaryChanged?.((id) => {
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
      {state.error && (
        <p role="alert" className="border-b px-6 py-3 text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p
          role="status"
          className="border-b px-6 py-2 text-xs text-muted-foreground"
        >
          {state.notice}
        </p>
      )}
      <PageBody scroll={false}>
        {!state.loaded ? (
          <div
            className="meetings-empty text-sm text-muted-foreground"
            role="status"
          >
            Loading meetings…
          </div>
        ) : !state.items.length && !state.error ? (
          <MeetingsEmpty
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
                          {meeting.state === "recording" && (
                            <Badge variant="secondary">Recording</Badge>
                          )}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {state.hasMore && (
                <div ref={nextPage} aria-hidden className="h-px" />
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
                <div
                  className="meetings-empty text-sm text-muted-foreground"
                  role="status"
                >
                  Opening meeting…
                </div>
              ) : state.detail ? (
                <MeetingDetail
                  key={state.detail.id}
                  library={library}
                  state={state}
                  timezone={timezone}
                  subjectName={subjectName}
                />
              ) : state.detailError ? (
                <p role="alert" className="p-6 text-sm text-destructive">
                  {state.detailError}
                </p>
              ) : (
                <MeetingsEmpty
                  title="Select a meeting"
                  description="Open a recording to read its personal summary and transcript."
                />
              )}
            </section>
          </div>
        )}
      </PageBody>
    </PageContainer>
  );
}

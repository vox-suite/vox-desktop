import { Fragment, useLayoutEffect, useRef } from "react";
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MeetingSummary } from "@/features/meetings/types";
import "./meeting-grid.css";

export type CalendarView = "Week" | "Month" | "Agenda";
const monday = { weekStartsOn: 1 } as const;
const key = (value: Date) => format(value, "yyyy-MM-dd");
function rangeStart(view: CalendarView, date: Date) {
  return view === "Week" ? startOfWeek(date, monday) : startOfMonth(date);
}

function tone(m: MeetingSummary) {
  if (m.state === "recording") return "live";
  if (
    m.processing === "failed" ||
    m.processing === "retrying_transcription" ||
    ["partial", "failed", "interrupted"].includes(m.state)
  )
    return "warning";
  if (/^slack\b/i.test(m.title)) return "purple";
  if (/^(google meet|chrome|meet)\b/i.test(m.title)) return "green";
  if (/^zoom\b/i.test(m.title)) return "blue";
  return "default";
}

export function MeetingGrid({
  view,
  anchor,
  today,
  groups,
  time,
  onMove,
  onDay,
  onOpen,
  status,
  loading,
  hidden,
}: {
  view: Exclude<CalendarView, "Agenda">;
  anchor: Date;
  today: Date;
  groups: Map<string, MeetingSummary[]>;
  time: Intl.DateTimeFormat;
  onMove: (date: Date) => void;
  onDay: (date: Date) => void;
  onOpen: (id: string) => void;
  status: (meeting: MeetingSummary) => React.ReactNode;
  loading: boolean;
  hidden: boolean;
}) {
  const week = view === "Week";
  const start = rangeStart(view, anchor);
  const end = week ? addDays(start, 6) : endOfMonth(start);
  const days = eachDayOfInterval({
    start: startOfWeek(start, monday),
    end: endOfWeek(end, monday),
  });
  const label = isSameMonth(start, end)
    ? format(start, "MMMM yyyy")
    : format(
        start,
        start.getFullYear() === end.getFullYear() ? "MMM" : "MMM yyyy",
      ) +
      " – " +
      format(end, "MMM yyyy");
  const move = week ? addWeeks : addMonths;
  const hours = new Intl.DateTimeFormat("en-GB", {
    timeZone: time.resolvedOptions().timeZone,
    hourCycle: "h23",
    hour: "2-digit",
  });
  const rows = days.map((date) => {
    const list =
      !week && !isSameMonth(date, start)
        ? []
        : [...(groups.get(key(date)) ?? [])].reverse();
    const byHour = new Map<number, MeetingSummary[]>();
    for (const m of list) {
      const h = Number(hours.format(m.created_ms));
      const batch = byHour.get(h) ?? [];
      batch.push(m);
      byHour.set(h, batch);
    }
    return { date, list, byHour };
  });
  const total = rows.reduce((n, row) => n + row.list.length, 0);
  const scroller = useRef<HTMLDivElement>(null);
  const range = key(start);
  const firstHour = total
    ? Math.min(...rows.flatMap((row) => [...row.byHour.keys()]))
    : 9;
  const initialHour = Math.max(0, firstHour - 1);
  const initialized = useRef("");
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || hidden || loading || initialized.current === view + range)
      return;
    el.scrollTop = week
      ? (el.querySelector<HTMLElement>('[data-hour="' + initialHour + '"]')
          ?.offsetTop ?? 0) - 66
      : 0;
    const target = Array.from(
      el.querySelectorAll<HTMLElement>("[data-event-day=true]"),
    ).at(-1);
    el.scrollLeft = target
      ? target.offsetLeft + target.offsetWidth - el.clientWidth
      : 0;
    initialized.current = view + range;
  }, [range, view, loading, initialHour, hidden, week]);
  function entry(m: MeetingSummary) {
    const at = time.format(m.created_ms);
    return (
      <button
        key={m.id}
        className="meeting-event"
        data-tone={tone(m)}
        title={at + " · " + m.title}
        onClick={() => onOpen(m.id)}
      >
        <time dateTime={new Date(m.created_ms).toISOString()}>{at}</time>
        <span className="meeting-event-title">{m.title}</span>
        {status(m)}
      </button>
    );
  }
  function dateButton(date: Date) {
    return (
      <button
        className="meeting-day-number"
        aria-current={key(date) === key(today) ? "date" : undefined}
        aria-label={format(date, "EEEE, MMMM d, yyyy")}
        onClick={() => onDay(date)}
      >
        {date.getDate()}
      </button>
    );
  }
  return (
    <section
      className="meeting-grid-panel"
      aria-label="Meeting calendar"
      aria-busy={loading}
    >
      <div className="meeting-grid-tools">
        <Button variant="outline" size="sm" onClick={() => onMove(today)}>
          Today
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={"Previous " + view.toLowerCase()}
          onClick={() => onMove(move(anchor, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={"Next " + view.toLowerCase()}
          onClick={() => onMove(move(anchor, 1))}
        >
          <ChevronRight />
        </Button>
        <h2 aria-live="polite">{label}</h2>
        <span className="meeting-grid-count">
          {loading ? "Loading…" : total + " meeting" + (total === 1 ? "" : "s")}
        </span>
      </div>
      <div className="meeting-grid-scroll" ref={scroller}>
        <div className={week ? "meeting-week" : "meeting-month"}>
          {week && (
            <div className="meeting-grid-head meeting-hour">
              {format(start, "'W'I")}
            </div>
          )}
          {rows.slice(0, 7).map(({ date, list }) => (
            <div
              key={key(date)}
              className="meeting-grid-head"
              data-event-day={!!list.length}
            >
              {format(date, "EEE")}
              {week && dateButton(date)}
            </div>
          ))}
          {week
            ? Array.from({ length: 24 }, (_, hour) => (
                <Fragment key={hour}>
                  <div className="meeting-hour" data-hour={hour}>
                    {hour % 12 || 12} {hour < 12 ? "AM" : "PM"}
                  </div>
                  {rows.map(({ date, byHour }) => (
                    <div
                      key={key(date)}
                      className="meeting-grid-cell"
                      data-today={key(today) === key(date)}
                    >
                      {byHour.get(hour)?.map(entry)}
                    </div>
                  ))}
                </Fragment>
              ))
            : rows.map(({ date, list }) => (
                <div
                  key={key(date)}
                  className="meeting-grid-cell"
                  data-today={key(today) === key(date)}
                  data-outside={!isSameMonth(date, start)}
                >
                  {dateButton(date)}
                  {list.slice(0, 2).map(entry)}
                  {list.length > 2 && (
                    <button
                      className="meeting-more"
                      onClick={() => onDay(date)}
                    >
                      +{list.length - 2} more
                    </button>
                  )}
                </div>
              ))}
        </div>
      </div>
    </section>
  );
}

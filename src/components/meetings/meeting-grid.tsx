import { useLayoutEffect, useRef } from "react";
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
import { dayMinutes, layoutWeek, type WeekBlock } from "./week-layout";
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
  const range = key(start);
  const blocks = week
    ? layoutWeek(days, groups, time.resolvedOptions().timeZone)
    : [];
  const rows = days.map((date, i) => ({
    date,
    list: week
      ? blocks[i].map((b) => b.meeting)
      : isSameMonth(date, start)
        ? [...(groups.get(key(date)) ?? [])].reverse()
        : [],
  }));
  const total = new Set(rows.flatMap((row) => row.list.map((m) => m.id))).size;
  const scroller = useRef<HTMLDivElement>(null);
  const firstHour =
    week && total
      ? Math.floor(Math.min(...blocks.flat().map((b) => b.start)) / 60)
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
  function entry(m: MeetingSummary, block?: WeekBlock) {
    const at = time.format(m.created_ms);
    const ms = m.duration_ms;
    const period =
      block && ms ? at + " – " + time.format(m.created_ms + ms) : at;
    const seconds = ms ? Math.ceil(ms / 1000) : 0;
    const duration = seconds
      ? [
          Math.floor(seconds / 60) ? Math.floor(seconds / 60) + " min" : "",
          seconds % 60 ? (seconds % 60) + " sec" : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "";
    const label = [period, m.title, duration].filter(Boolean).join(" · ");
    const span = block ? block.end - block.start : 0;
    return (
      <button
        key={m.id}
        className="meeting-event"
        data-tone={tone(m)}
        title={label}
        style={
          block
            ? {
                top: (100 * block.start) / dayMinutes + "%",
                height: (100 * span) / dayMinutes + "%",
                left:
                  "calc(" + (100 * block.column) / block.columns + "% + 2px)",
                width: "calc(" + 100 / block.columns + "% - 4px)",
              }
            : undefined
        }
        data-size={
          block
            ? span < 23
              ? "short"
              : span < 38
                ? "medium"
                : "long"
            : undefined
        }
        onClick={() => onOpen(m.id)}
      >
        <time dateTime={new Date(m.created_ms).toISOString()}>{period}</time>
        {block && duration && <span className="sr-only">{duration}</span>}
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
          {week ? (
            <>
              <div className="meeting-hours">
                {Array.from({ length: 24 }, (_, hour) => (
                  <div key={hour} className="meeting-hour" data-hour={hour}>
                    {hour % 12 || 12} {hour < 12 ? "AM" : "PM"}
                  </div>
                ))}
              </div>
              {rows.map(({ date }, i) => (
                <div
                  key={key(date)}
                  className="meeting-grid-cell"
                  data-today={key(today) === key(date)}
                >
                  {blocks[i].map((block) => entry(block.meeting, block))}
                </div>
              ))}
            </>
          ) : (
            rows.map(({ date, list }) => (
              <div
                key={key(date)}
                className="meeting-grid-cell"
                data-today={key(today) === key(date)}
                data-outside={!isSameMonth(date, start)}
              >
                {dateButton(date)}
                {list.slice(0, 2).map((m) => entry(m))}
                {list.length > 2 && (
                  <button className="meeting-more" onClick={() => onDay(date)}>
                    +{list.length - 2} more
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

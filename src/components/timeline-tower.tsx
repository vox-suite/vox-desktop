import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Layers,
  SquarePen,
} from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  addDays,
  addMonths,
  startOfMonth,
  weeksInMonth,
} from "@/lib/span-layout";
import { connector, sourceLabel } from "@/features/timeline/source";
import { getBrand } from "@/components/connected-apps/brands";
import type {
  TimelineDaySummary,
  TimelineEntry,
} from "@/features/timeline/api";
import { dayKey } from "@/features/timeline/day-store";
import "./timeline-tower.css";

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const titleDate = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const shortDate = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const monthName = new Intl.DateTimeFormat(undefined, { month: "long" });
const monthYear = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});
const year = new Intl.DateTimeFormat(undefined, { year: "numeric" });
export type TimelineMode = "day" | "week" | "month";
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const coarse = new Set(["year", "month", "day"]);
function TimelinePeriodPicker({
  mode,
  date,
  days,
  onPick,
}: {
  mode: "week" | "month";
  date: Date;
  days: Date[];
  onPick: (date?: Date) => void;
}) {
  const weekly = mode === "week";
  const [month, setMonth] = useState(() =>
    startOfMonth(weekly ? days[0] : date),
  );
  const step = weekly ? 1 : 12;
  const unit = weekly ? "month" : "year";
  const choices = weekly
    ? weeksInMonth(month).map((week) => {
        const start = week[0];
        const end = week[week.length - 1];
        return {
          date: start,
          label: shortDate.formatRange(start, end),
          selected: +start === +days[0] && +end === +days[days.length - 1],
        };
      })
    : Array.from({ length: 12 }, (_, index) => {
        const start = addMonths(month, index - month.getMonth());
        return {
          date: start,
          label: monthName.format(start),
          selected: +start === +startOfMonth(date),
        };
      });
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className="tower-control"
          aria-label={`Previous ${unit}`}
          onClick={() => setMonth((value) => addMonths(value, -step))}
        >
          <ChevronLeft size={15} aria-hidden="true" />
        </button>
        <h2 aria-live="polite" className="text-sm font-medium">
          {weekly ? monthYear.format(month) : year.format(month)}
        </h2>
        <button
          type="button"
          className="tower-control"
          aria-label={`Next ${unit}`}
          onClick={() => setMonth((value) => addMonths(value, step))}
        >
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
      <div className={weekly ? "grid gap-1" : "grid grid-cols-3 gap-1"}>
        {choices.map((choice) => (
          <button
            key={dayKey(choice.date)}
            type="button"
            className="tower-control aria-pressed:bg-foreground/10"
            aria-pressed={choice.selected}
            onClick={() => onPick(choice.selected ? undefined : choice.date)}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </>
  );
}

type TowerDay = {
  date: Date;
  key: string;
  rows: Map<number, TimelineEntry[]>;
  untimed: TimelineEntry[];
  count: number;
};

function buildDays(
  days: Date[],
  entries: TimelineEntry[],
  counts?: Map<string, TimelineDaySummary>,
) {
  const result: TowerDay[] = days.map((date) => ({
    date,
    key: dayKey(date),
    rows: new Map(),
    untimed: [],
    count: 0,
  }));
  const byKey = new Map(result.map((day) => [day.key, day]));
  for (const entry of entries) {
    const date = new Date(entry.event.occurred_at);
    const day = byKey.get(dayKey(date));
    if (!day) continue;
    day.count++;
    if (coarse.has(entry.event.time_precision)) {
      day.untimed.push(entry);
      continue;
    }
    const slot =
      date.getHours() * 4 +
      (entry.event.time_precision === "hour"
        ? 0
        : Math.floor(date.getMinutes() / 15));
    const row = day.rows.get(slot);
    if (row) row.push(entry);
    else day.rows.set(slot, [entry]);
  }
  for (const day of result) {
    day.count = counts?.get(day.key)?.count ?? day.count;
    for (const row of day.rows.values()) {
      row.sort(
        (a, b) =>
          Date.parse(a.event.occurred_at) - Date.parse(b.event.occurred_at) ||
          a.event.id.localeCompare(b.event.id),
      );
    }
  }
  return result;
}

function eventTime({ event }: TimelineEntry) {
  const date = new Date(event.occurred_at);
  switch (event.time_precision) {
    case "year":
      return year.format(date);
    case "month":
      return monthYear.format(date);
    case "day":
      return shortDate.format(date);
    case "hour":
      return date.toLocaleTimeString(undefined, { hour: "numeric" }) + " hour";
    default:
      return clock.format(date);
  }
}

function EventList({
  entries,
  label,
  children,
  onSelect,
}: {
  entries: TimelineEntry[];
  label: string;
  children: React.ReactElement;
  onSelect: (entry: TimelineEntry) => void;
}) {
  const [limit, setLimit] = useState(50);
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) setLimit(50);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent aria-label={label} className="max-h-80 overflow-y-auto">
        <strong className="px-1 text-xs">{label}</strong>
        {entries.slice(0, limit).map((entry) => (
          <button
            key={entry.event.id}
            className="tower-list-event"
            onClick={() => onSelect(entry)}
          >
            <span>{entry.event.title}</span>
            <small>
              {eventTime(entry)} · {sourceLabel(connector(entry))}
            </small>
          </button>
        ))}
        {limit < entries.length && (
          <button
            className="tower-control"
            onClick={() => setLimit(limit + 50)}
          >
            Show more events
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function MonthTowers({
  days,
  onOpenDay,
}: {
  days: TowerDay[];
  onOpenDay: (day: Date) => void;
}) {
  const peak = Math.max(1, ...days.map((day) => day.count));
  return (
    <div className="tower-month">
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} className="tower-weekday">
          {weekday.format(new Date(2024, 0, 7 + i))}
        </span>
      ))}
      {days.map(({ date, key, count }, i) => (
        <button
          key={key}
          className="tower-month-day"
          style={i === 0 ? { gridColumnStart: date.getDay() + 1 } : undefined}
          onClick={() => onOpenDay(date)}
          aria-label={`${titleDate.format(date)}, ${count} events`}
        >
          <span>{date.getDate()}</span>
          {!!count && (
            <>
              <i
                className="tower-silhouette"
                aria-hidden="true"
                style={{ height: `${18 + 58 * Math.sqrt(count / peak)}%` }}
              />
              <small>{count.toLocaleString()}</small>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

function TowerField({
  days,
  mode,
  onSelect,
  onOpenDay,
  loading,
  unavailable,
}: {
  days: TowerDay[];
  mode: "day" | "week";
  onSelect: (entry: TimelineEntry) => void;
  onOpenDay: (day: Date) => void;
  loading: boolean;
  unavailable: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 720, height: 600 });
  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  const [focused, setFocused] = useState<string>();
  const single = mode === "day";
  const preferred = single ? (width < 540 ? 25 : 36) : width < 620 ? 14 : 20;
  const slots = new Set(days.flatMap((day) => [...day.rows.keys()]));
  const first = slots.size ? Math.floor(Math.min(...slots) / 12) * 12 : 0;
  const end = slots.size
    ? Math.min(96, Math.ceil((Math.max(...slots) + 1) / 12) * 12)
    : 96;
  const padding = single ? 68 : 102;
  const remaining = height - padding - (end - first - slots.size) * 3;
  const tile = Math.min(
    preferred,
    Math.max(
      single ? 22 : 14,
      Math.floor(remaining / Math.max(slots.size, 1)) - 5,
    ),
  );
  const ticks = Array.from(
    { length: (end - first) / 12 + 1 },
    (_, i) => first + i * 12,
  );
  const indexed = Array.from({ length: end - first }, (_, i) => end - i - 1);
  // Reserve a readable face for occupied quarters. Empty quarters share the remaining clock space.
  const rowHeight = (slot: number) => (slots.has(slot) ? tile + 5 : 3);
  const minimum = indexed.reduce((h, slot) => h + rowHeight(slot), 0);
  const weeklyColumn = Math.max(54, (width - 74) / days.length);
  const capacity = single
    ? Math.max(3, Math.min(9, Math.floor((width * 0.38) / (tile + 2))))
    : Math.max(2, Math.min(5, Math.floor((weeklyColumn - 8) / (tile + 2))));
  const newestRow = days[0].rows.get(Math.max(...days[0].rows.keys()));
  const selectedId =
    focused ??
    (single
      ? newestRow?.[
          newestRow.length > capacity ? capacity - 2 : newestRow.length - 1
        ].event.id
      : undefined);
  const untimed = days.flatMap((day) => day.untimed);
  return (
    <>
      <div className="tower-scroll" ref={stage}>
        <div
          className={`tower-plot tower-${mode}`}
          style={
            {
              "--tile": `${tile}px`,
              "--days": days.length,
              "--plot-min": `${minimum + padding}px`,
              "--plot-width": single ? "0px" : `${days.length * 54 + 74}px`,
            } as CSSProperties
          }
        >
          <div
            className="tower-clockfield"
            style={{
              gridTemplateRows: indexed
                .map((slot) => `minmax(${rowHeight(slot)}px, 1fr)`)
                .join(" "),
            }}
          >
            {ticks.map((slot) => (
              <span
                key={slot}
                className="tower-tick"
                data-last={slot === first}
                style={{
                  gridRow: Math.min(indexed.length, end - slot + 1),
                  gridColumn: "1 / -1",
                }}
              >
                <time>{String(slot / 4).padStart(2, "0")}:00</time>
              </span>
            ))}
            {days.map((day, d) =>
              [...day.rows.entries()]
                .sort(([a], [b]) => a - b)
                .map(([slot, entries]) => {
                  const visible =
                    entries.length > capacity
                      ? entries.slice(0, capacity - 1)
                      : entries;
                  const overflow = entries.length - visible.length;
                  const selected = visible.find(
                    (entry) => entry.event.id === selectedId,
                  );
                  return (
                    <div
                      className="tower-level"
                      key={day.key + slot}
                      data-active={!!selected}
                      data-slot={slot}
                      style={
                        {
                          gridRow: end - slot,
                          gridColumn: d + 1,
                          "--lean": single
                            ? (((slot * 7) % 5) - 2) * tile * 0.29 + "px"
                            : "0px",
                        } as CSSProperties
                      }
                    >
                      <div className="tower-blocks">
                        {visible.map((entry, i) => {
                          const source = connector(entry);
                          const Icon =
                            source === "manual"
                              ? SquarePen
                              : getBrand(source).icon;
                          const label = `${entry.event.title} · ${eventTime(entry)} · ${sourceLabel(source)}`;
                          return (
                            <button
                              type="button"
                              className="tower-cube"
                              key={entry.event.id}
                              data-tone={(slot + i * 3) % 5}
                              data-selected={entry.event.id === selectedId}
                              data-source={source}
                              title={label}
                              aria-label={label}
                              onFocus={() => setFocused(entry.event.id)}
                              onPointerEnter={() => setFocused(entry.event.id)}
                              onClick={() => onSelect(entry)}
                            >
                              <Icon aria-hidden="true" />
                            </button>
                          );
                        })}
                        {overflow > 0 && (
                          <EventList
                            entries={entries.slice(visible.length)}
                            label={`${overflow} more events · ${shortDate.format(day.date)}`}
                            onSelect={onSelect}
                          >
                            <button
                              className="tower-cube tower-count"
                              aria-label={`Show ${overflow} more events at ${eventTime(entries[0])}`}
                            >
                              {overflow < 100 ? `+${overflow}` : "99+"}
                            </button>
                          </EventList>
                        )}
                      </div>
                      {single && selected && (
                        <div
                          className="tower-callout"
                          data-edge={
                            slot >= end - 3
                              ? "top"
                              : slot <= first + 2
                                ? "bottom"
                                : undefined
                          }
                        >
                          <time>{eventTime(selected)}</time>
                          <button onClick={() => onSelect(selected)}>
                            <span>{selected.event.title}</span>
                            <ArrowUpRight size={13} />
                          </button>
                          <small>
                            {sourceLabel(connector(selected))}
                            {selected.event.ended_at &&
                              ` · until ${clock.format(new Date(selected.event.ended_at))}`}
                          </small>
                        </div>
                      )}
                    </div>
                  );
                }),
            )}
            {!slots.size && (
              <p className="tower-empty" role="status">
                {unavailable
                  ? "Timeline activity is unavailable."
                  : loading
                    ? "Loading events…"
                    : untimed.length
                      ? "No events with a recorded time."
                      : "No events in this range."}
              </p>
            )}
          </div>
          {!single && (
            <div className="tower-day-labels">
              {days.map((day) => (
                <button
                  key={day.key}
                  onClick={() => onOpenDay(day.date)}
                  aria-label={`Open ${titleDate.format(day.date)}`}
                >
                  {weekday.format(day.date)} <b>{day.date.getDate()}</b>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {!!untimed.length && (
        <div className="tower-shelf">
          <EventList entries={untimed} label="Time unknown" onSelect={onSelect}>
            <button className="tower-control">
              <Layers size={14} /> Time unknown <b>{untimed.length}</b>
            </button>
          </EventList>
        </div>
      )}
    </>
  );
}

export function TimelineTower({
  days,
  mode,
  initialDay,
  entries,
  counts,
  loading,
  unavailable,
  onChangeDate,
  onOpenDay,
  onSelect,
}: {
  days: Date[];
  mode: TimelineMode;
  initialDay: Date;
  entries: TimelineEntry[];
  counts?: Map<string, TimelineDaySummary>;
  loading: boolean;
  unavailable: boolean;
  onChangeDate: (date: Date, mode: TimelineMode) => void;
  onOpenDay: (day: Date) => void;
  onSelect: (entry: TimelineEntry) => void;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const towers = useMemo(
    () => buildDays(days, entries, counts),
    [days, entries, counts],
  );
  const start = days[0],
    end = days[days.length - 1];
  const fullMonth =
    mode === "month" &&
    start.getDate() === 1 &&
    dayKey(addDays(addMonths(start, 1), -1)) === dayKey(end);
  const period =
    mode === "day"
      ? titleDate.format(start)
      : fullMonth
        ? monthYear.format(start)
        : shortDate.formatRange(start, end);
  const picker = mode === "day" ? "Choose date" : `Choose ${mode}`;
  const total = towers.reduce((sum, day) => sum + day.count, 0);
  function step(direction: -1 | 1) {
    if (mode === "month")
      return onChangeDate(addMonths(startOfMonth(start), direction), mode);
    const next = addDays(
      start,
      mode === "week" && direction === 1 ? 7 : direction,
    );
    onChangeDate(
      mode === "week" && direction === 1 && start.getMonth() !== next.getMonth()
        ? startOfMonth(next)
        : next,
      mode,
    );
  }
  return (
    <section className="timeline-tower" aria-label="Timeline tower">
      <header className="tower-header">
        <div className="tower-heading">
          <div className="tower-path">
            <b>vox</b>
            <span>/</span> Timeline
          </div>
          <div className="tower-period">
            <h1>
              <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                <PopoverTrigger asChild>
                  <button aria-label={`${picker}, ${period}`}>{period}</button>
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  aria-label={picker}
                  className={mode === "day" ? "w-auto p-0" : "w-64"}
                >
                  {mode === "day" ? (
                    <Calendar
                      mode="single"
                      selected={initialDay}
                      defaultMonth={initialDay}
                      onSelect={(date) => {
                        if (date) {
                          onChangeDate(date, mode);
                          setCalendarOpen(false);
                        }
                      }}
                    />
                  ) : (
                    <TimelinePeriodPicker
                      mode={mode}
                      date={initialDay}
                      days={days}
                      onPick={(date) => {
                        setCalendarOpen(false);
                        if (date) onChangeDate(date, mode);
                      }}
                    />
                  )}
                </PopoverContent>
              </Popover>
            </h1>
            <div className="tower-step">
              {([-1, 1] as const).map((direction) => (
                <button
                  key={direction}
                  className="tower-control"
                  aria-label={`${direction < 0 ? "Previous" : "Next"} ${mode}`}
                  onClick={() => step(direction)}
                >
                  {direction < 0 ? (
                    <ChevronLeft size={16} />
                  ) : (
                    <ChevronRight size={16} />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
        <Tabs
          value={mode}
          onValueChange={(v) => onChangeDate(initialDay, v as TimelineMode)}
        >
          <TabsList aria-label="Timeline range">
            <TabsTrigger value="day">Day</TabsTrigger>
            <TabsTrigger value="week">Week</TabsTrigger>
            <TabsTrigger value="month">Month</TabsTrigger>
          </TabsList>
        </Tabs>
      </header>
      {mode === "month" ? (
        <MonthTowers days={towers} onOpenDay={onOpenDay} />
      ) : (
        <TowerField
          days={towers}
          mode={mode}
          loading={loading}
          unavailable={unavailable}
          onOpenDay={onOpenDay}
          onSelect={onSelect}
        />
      )}
      <footer className="tower-footer">
        <span>
          {loading ? (
            <span role="status">Loading activity…</span>
          ) : unavailable ? (
            "Activity unavailable"
          ) : (
            `${total.toLocaleString()} ${total === 1 ? "event" : "events"}`
          )}
        </span>
        <span>
          {mode === "month"
            ? "Daily totals"
            : Intl.DateTimeFormat()
                .resolvedOptions()
                .timeZone.replaceAll("_", " ")}
        </span>
      </footer>
    </section>
  );
}

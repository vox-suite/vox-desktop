import { useMemo, useState } from "react";
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  getDaysInMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import type { DateRange } from "react-day-picker";
import { daysFrom } from "@/lib/span-format";
import type { ViewMode } from "./spans/range-utils";

type Period = ViewMode | "all";

export function useDateFilter(
  initial: Period,
  fallback: Date,
  today = new Date(),
) {
  const [mode, setMode] = useState(initial);
  const [cursor, setCursor] = useState<Date>();
  const [range, setRange] = useState<DateRange>();
  const timestamp = startOfDay(cursor ?? fallback).getTime();
  const anchor = useMemo(() => new Date(timestamp), [timestamp]);
  const custom = !!(
    range?.from &&
    range.to &&
    differenceInCalendarDays(range.to, range.from)
  );
  const days = useMemo(() => {
    if (range?.from && range.to)
      return daysFrom(
        range.from,
        differenceInCalendarDays(range.to, range.from) + 1,
      );
    if (mode === "week") return daysFrom(startOfWeek(anchor), 7);
    if (mode === "month")
      return daysFrom(startOfMonth(anchor), getDaysInMonth(anchor));
    return [anchor];
  }, [anchor, mode, range]);

  function select(next: Period, date: Date = anchor) {
    setRange(undefined);
    setCursor(next === "all" ? undefined : date);
    setMode(next);
  }
  function move(direction: number) {
    if (mode === "all") return;
    if (custom) {
      const from = addDays(anchor, direction * days.length);
      setCursor(from);
      setRange({ from, to: addDays(from, days.length - 1) });
    } else if (mode === "month") {
      select(mode, addMonths(anchor, direction));
    } else {
      select(mode, addDays(anchor, direction * (mode === "day" ? 1 : 7)));
    }
  }
  function pick(next: DateRange | undefined) {
    setRange(next);
    if (next?.from) {
      setCursor(next.from);
      setMode(
        next.to && differenceInCalendarDays(next.to, next.from)
          ? "week"
          : "day",
      );
    }
  }
  return { anchor, mode, today, days, range, custom, select, move, pick };
}

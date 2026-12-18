import { addDays, format } from "date-fns";
import type { MeetingSummary } from "@/features/meetings/types";

export const dayMinutes = 1440;
const minimumMinutes = 10; // 20px hit target at two pixels per minute
export type WeekBlock = {
  meeting: MeetingSummary;
  start: number;
  end: number;
  column: number;
  columns: number;
};

// Assign lanes within a connected group. Adjacent, non-overlapping calls
// regain the entire day column as soon as the preceding group has ended.
function arrange(blocks: WeekBlock[]) {
  blocks.sort((a, b) => a.start - b.start || b.end - a.end);
  let group: WeekBlock[] = [];
  let ends: number[] = [];
  function finish() {
    for (const block of group) block.columns = ends.length;
    group = [];
    ends = [];
  }
  for (const block of blocks) {
    if (ends.every((end) => end <= block.start)) finish();
    const free = ends.findIndex((end) => end <= block.start);
    block.column = free < 0 ? ends.length : free;
    ends[block.column] = block.end;
    group.push(block);
  }
  finish();
}

export function layoutWeek(
  days: Date[],
  groups: Map<string, MeetingSummary[]>,
  timeZone: string,
) {
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const localDate = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  function minute(ms: number) {
    const [h, m, s] = clock.format(ms).split(":").map(Number);
    return h * 60 + m + s / 60 + (ms % 1000) / 60000;
  }
  const result = days.map(() => [] as WeekBlock[]);
  function insert(
    index: number,
    meeting: MeetingSummary,
    start: number,
    stop: number,
  ) {
    if (!result[index] || stop <= start) return;
    const top = Math.min(start, dayMinutes - minimumMinutes);
    result[index].push({
      meeting,
      start: top,
      end: Math.min(dayMinutes, Math.max(stop, top + minimumMinutes)),
      column: 0,
      columns: 1,
    });
  }
  // Include Sunday night when looking at the following Monday.
  for (let index = -1; index < days.length; index++) {
    const date = days[index] ?? addDays(days[0], -1);
    const key = format(date, "yyyy-MM-dd");
    for (const meeting of groups.get(key) ?? []) {
      const start = minute(meeting.created_ms);
      const duration = meeting.duration_ms || 0;
      if (!duration) {
        insert(index, meeting, start, start + minimumMinutes);
        continue;
      }
      const endMs = meeting.created_ms + duration;
      const endKey = localDate.format(endMs);
      const end = minute(endMs);
      if (endKey === key) {
        // A repeated hour at the end of daylight saving can move the clock back.
        insert(
          index,
          meeting,
          start,
          end > start ? end : start + duration / 60000,
        );
      } else {
        insert(index, meeting, start, dayMinutes);
        for (let next = Math.max(0, index + 1); next < days.length; next++) {
          const nextKey = format(days[next], "yyyy-MM-dd");
          if (nextKey > endKey) break;
          insert(next, meeting, 0, nextKey === endKey ? end : dayMinutes);
        }
      }
    }
  }
  result.forEach(arrange);
  return result;
}

import type { Row } from "read-excel-file/browser";

const aliases = {
  title: [
    "game title",
    "game name",
    "title name",
    "title",
    "product name",
    "application name",
    "app name",
    "game",
  ],
  start: [
    "session start",
    "session start time",
    "start date time",
    "start datetime",
    "start timestamp",
    "started at",
    "start time",
    "start date",
    "start",
    "played at",
    "date and time",
    "date time",
    "datetime",
    "timestamp",
  ],
  end: [
    "session end",
    "session end time",
    "end date time",
    "end datetime",
    "end timestamp",
    "ended at",
    "end time",
    "end",
  ],
  seconds: [
    "duration seconds",
    "duration in seconds",
    "play duration seconds",
    "play time seconds",
    "session duration seconds",
  ],
  platform: [
    "console",
    "console type",
    "device",
    "device type",
    "device model",
    "platform",
    "system",
  ],
};

export type GameplayField = keyof typeof aliases;
export type GameplayColumns = Record<GameplayField, number>;

function headerName(cell: Row[number]) {
  return typeof cell === "string"
    ? cell
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/ utc$/, "")
    : "";
}

export function suggestedColumns(header: Row): GameplayColumns {
  const names = header.map(headerName);
  const find = (field: GameplayField) =>
    names.findIndex((name) => aliases[field].includes(name));
  return {
    title: find("title"),
    start: find("start"),
    end: find("end"),
    seconds: find("seconds"),
    platform: find("platform"),
  };
}

function instant(cell: Row[number] | undefined) {
  if (cell instanceof Date && Number.isFinite(cell.getTime())) {
    return cell.toISOString();
  }
  if (typeof cell !== "string") return undefined;
  const parts = cell
    .trim()
    .match(
      /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?\s*(Z|UTC|[+-]\d{2}:?\d{2})?$/i,
    );
  if (!parts) return undefined;
  const [
    ,
    year,
    month,
    day,
    hours,
    minutes,
    seconds = "00",
    fraction = "",
    zone = "Z",
  ] = parts;
  const pad = (value: string) => value.padStart(2, "0");
  const calendar = `${year}-${pad(month)}-${pad(day)}`;
  const time = `${pad(hours)}:${minutes}:${seconds}${fraction}`;
  const utc = new Date(`${calendar}T${time}Z`);
  if (
    !Number.isFinite(utc.getTime()) ||
    utc.toISOString().slice(0, 16) !== `${calendar}T${time.slice(0, 5)}`
  )
    return undefined;
  const date = new Date(
    `${calendar}T${time}${zone.toUpperCase() === "UTC" ? "Z" : zone.toUpperCase()}`,
  );
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function secondsEnd(start: string, cell: Row[number] | undefined) {
  const value =
    typeof cell === "string" && /^\d+(\.\d+)?$/.test(cell.trim())
      ? Number(cell)
      : cell;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    return undefined;
  const date = new Date(Date.parse(start) + value * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

const consoleApps =
  /^(netflix|youtube|spotify|twitch|disney\+|prime video|media player|messages plugin|trophy plugin|system ui|playstation store)$/i;

export function gameplaySessions(rows: Row[], columns: GameplayColumns) {
  if (columns.title < 0 || columns.start < 0 || columns.title === columns.start)
    return { sessions: [], skipped: 0 };

  const sessions = [];
  let skipped = 0;
  for (const row of rows) {
    if (row.every((cell) => cell === null || cell === "")) continue;
    const name = row[columns.title];
    const title = typeof name === "string" ? name.trim() : "";
    const device = row[columns.platform];
    const platform = typeof device === "string" ? device.trim() : "";
    const ps5 = /\bps\s*5\b|\bplaystation\s*5\b/i.test(platform);
    const otherConsole =
      /\bps\s*[1-4]\b|\bplaystation\s*[1-4]\b|\bps\s*vita\b|\bpsp\b/i.test(
        platform,
      );
    const started_at = instant(row[columns.start]);
    if (
      !title ||
      [...title].length > 240 ||
      consoleApps.test(title) ||
      !started_at ||
      (otherConsole && !ps5)
    ) {
      skipped += 1;
      continue;
    }
    const end =
      instant(row[columns.end]) ?? secondsEnd(started_at, row[columns.seconds]);
    sessions.push({
      title,
      started_at,
      ended_at: end && end > started_at ? end : undefined,
      platform: ps5 ? "PS5" : undefined,
    });
  }
  return { sessions, skipped };
}

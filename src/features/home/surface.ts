const measures = [
  "events",
  "minutes",
  "upcoming",
  "next",
  "overdue",
  "suggested",
  "due",
] as const;
type Measure = (typeof measures)[number];
export type Highlight = {
  component: "stat" | "bars" | "agenda";
  data: {
    source: string;
    measure: Measure;
    value: number;
    bins?: number[];
    title?: string;
    at?: string;
  };
};
export type Surface = {
  version: 1;
  layout: "row" | "lead" | "stack";
  as_of: string;
  selected_by: "agent" | "fallback";
  items: Highlight[];
};

function record(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}
function validHighlight(input: unknown): input is Highlight {
  if (!record(input) || !record(input.data)) return false;
  const { source, measure, value, bins, title, at } = input.data;
  if (
    typeof source !== "string" ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(source) ||
    !measures.some((key) => key === measure) ||
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1
  )
    return false;
  if (measure === "next")
    return (
      input.component === "agenda" &&
      typeof title === "string" &&
      title.length <= 200 &&
      typeof at === "string" &&
      Number.isFinite(Date.parse(at))
    );
  if (input.component === "bars")
    return (
      measure === "events" &&
      Array.isArray(bins) &&
      bins.length === 6 &&
      bins.every((n) => Number.isSafeInteger(n) && n >= 0) &&
      bins.reduce((a, b) => a + b, 0) === value
    );
  return input.component === "stat";
}
export function parseSurface(input: unknown): Surface {
  if (
    !record(input) ||
    input.version !== 1 ||
    (input.selected_by !== "agent" && input.selected_by !== "fallback") ||
    !["row", "lead", "stack"].some((layout) => layout === input.layout) ||
    typeof input.as_of !== "string" ||
    !Number.isFinite(Date.parse(input.as_of)) ||
    !Array.isArray(input.items) ||
    input.items.length > 3 ||
    !input.items.every(validHighlight)
  )
    throw new Error("Invalid Home surface");
  return input as Surface;
}

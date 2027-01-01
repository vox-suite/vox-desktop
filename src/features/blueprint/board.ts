import { z } from "zod";
import { shape } from "./scene.ts";
import type { Drawing } from "./document.ts";

const name = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const stroke = z.tuple([
  z.literal("stroke"),
  z
    .array(
      z.tuple([
        z.number().min(-10000).max(10000),
        z.number().min(-10000).max(10000),
      ]),
    )
    .min(2)
    .max(256),
]);
const mark = z.strictObject({ part: name, shape: z.union([shape, stroke]) });
function withinLimit(list: z.infer<typeof mark>[]) {
  const strokes = list.filter((m) => m.shape[0] === "stroke").length;
  return strokes <= 128 && list.length - strokes <= (strokes ? 31 : 32);
}
export const annotations = z
  .array(mark)
  .max(160)
  .refine(withinLimit)
  .refine((a) => new Set(a.map((m) => m.part)).size === a.length);
export type Mark = z.infer<typeof mark>;
// Freehand strokes are local-only. Legacy marks already have this same
// disjoint shape, so reopening an old board needs no ownership migration.
export const author = (m: Mark) => (m.shape[0] === "stroke" ? "user" : "vox");
export function penBounds(marks: Mark[]) {
  return marks.flatMap(({ shape }) => {
    if (shape[0] !== "stroke") return [];
    const x = shape[1].map((p) => p[0]);
    const y = shape[1].map((p) => p[1]);
    return [
      [
        Math.floor(Math.min(...x)),
        Math.floor(Math.min(...y)),
        Math.ceil(Math.max(...x)),
        Math.ceil(Math.max(...y)),
      ],
    ];
  });
}
export const tools = [
  mark.extend({ kind: z.literal("mark") }),
  z.strictObject({ kind: z.literal("erase"), part: name }),
  z.strictObject({ kind: z.literal("wipe") }),
] as const;
export type InkEdit = z.infer<(typeof tools)[number]>;
export const isInk = (op: { kind: string }): op is InkEdit =>
  op.kind === "mark" || op.kind === "erase" || op.kind === "wipe";

// Resolve once against the current selection. Never regenerate the animated
// layer, replace another row, or commit half of an invalid batch.
export function annotate(
  d: Drawing,
  id: string | null,
  ops: InkEdit[],
  source: "pen" | "vox",
): Drawing {
  const row = d.steps.find((s) => s.id === id);
  if (!row || ops.length > 32) throw Error("Select a drawing first");
  const original = row.marks ?? [];
  const next = new Map(original.map((m) => [m.part, m]));
  for (const op of ops) {
    if (op.kind !== "wipe") {
      const old = next.get(op.part);
      if (source === "vox" && old && author(old) === "user")
        throw Error("Learner ink is read-only");
      if (
        op.kind === "mark" &&
        ((op.shape[0] === "stroke") !== (source === "pen") ||
          (source === "pen" && old))
      )
        throw Error("Wrong ink type");
    }
    if (op.kind === "wipe" && ops.length === 1) {
      for (const m of next.values())
        if (source === "pen" || author(m) === "vox") next.delete(m.part);
    } else if (op.kind === "mark")
      next.set(op.part, mark.parse({ part: op.part, shape: op.shape }));
    else if (op.kind !== "erase" || !next.delete(op.part))
      throw Error("Unknown annotation");
    if (!withinLimit([...next.values()]))
      throw Error("Annotation limit reached");
  }
  const marks = [...next.values()];
  return { ...d, steps: d.steps.map((s) => (s === row ? { ...s, marks } : s)) };
}

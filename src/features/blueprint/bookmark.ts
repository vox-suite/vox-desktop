import { z } from "zod";

const ms = z.number().int().min(0).max(45000);
export const bookmarkSchema = z.object({
  ticket: z.string().min(1).max(854000),
  id: z.string().min(1).max(48),
  elapsed: ms,
  duration: ms,
  ended: z.boolean(),
  lesson: z.object({
    exercise: z.number().int().positive(),
    total: z.number().int().positive(),
  }),
  words: z
    .array(z.tuple([z.number(), z.number()]))
    .max(1024)
    .nullish(),
  cues: z
    .array(z.tuple([z.string(), z.number(), z.number()]))
    .max(1024)
    .nullish(),
});
export type Bookmark = z.infer<typeof bookmarkSchema>;
export function frozenInk(mark?: Bookmark) {
  if (!mark || mark.elapsed >= mark.duration) return;
  const { id, elapsed, duration, words, cues } = mark;
  return {
    type: "ink" as const,
    id,
    elapsed,
    duration,
    words,
    cues,
    held: true,
  };
}

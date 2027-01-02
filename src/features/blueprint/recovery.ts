import { boardTitle } from "./title";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { Blueprint } from "./document";
import { bookmarkSchema } from "./bookmark";

export type DeviceIO = (
  op: "save" | "list" | "open" | "position" | "delete",
  id?: string,
  value?: unknown,
) => Promise<unknown>;
export const deviceIO =
  (account: string): DeviceIO =>
  (op, id, value) =>
    invoke("blueprint_recovery", { account, op, id, value });
const uuid = z.string().uuid();
const header = z.object({
  id: uuid,
  title: z.string(),
  updated: z.number(),
  cloud: uuid.nullable(),
  synced: z.boolean().optional(),
});
export type LocalItem = z.infer<typeof header>;
const envelope = z.object({
  version: z.literal(1),
  id: uuid,
  voiceKey: uuid,
  sheet: z.object({}).passthrough(),
  messages: z.array(
    z.object({ from: z.enum(["user", "vox"]), text: z.string().max(4096) }),
  ),
  selected: z.string().nullable(),
  mark: bookmarkSchema.optional(),
  cloud: z.object({
    id: uuid.nullable(),
    revision: z.number().int().nonnegative(),
    status: z.enum(["empty", "saved", "saving", "failed", "conflict"]),
  }),
});
const cursor = z.object({
  voiceKey: uuid,
  line: z.string().optional(),
  selected: z.string().nullable().optional(),
  elapsed: z.number().int().nonnegative().optional(),
  draft: z.string().max(1000),
  graph: z.boolean(),
  index: z.number().int().nonnegative().optional(),
  slide: z
    .object({
      offset: z.number().nonnegative(),
    })
    .optional(),
});

export async function localList(io: DeviceIO) {
  return z
    .array(header)
    .parse(await io("list"))
    .sort((a, b) => b.updated - a.updated);
}
export async function reopen(io: DeviceIO, id: string) {
  const result = z
    .object({ data: envelope, position: z.unknown() })
    .parse(await io("open", uuid.parse(id)));
  const data = result.data;
  if (data.id !== id) throw Error("Session changed");
  const sheet = new Blueprint(id);
  sheet.restore(data.sheet);
  sheet.voiceKey = data.voiceKey as typeof sheet.voiceKey;
  sheet.sync({
    ...data.cloud,
    status: data.cloud.status === "saving" ? "failed" : data.cloud.status,
  });
  const pos = cursor.safeParse(result.position).data;
  const view = pos?.voiceKey === data.voiceKey ? pos : undefined;
  sheet.remember({ draft: view?.draft ?? "", graph: view?.graph ?? false });
  const mark = data.mark;
  const selected = mark ? data.selected : (view?.selected ?? data.selected);
  const at = sheet.snapshot().drawing.steps.findIndex((s) => s.id === selected);
  sheet.recoverView(
    selected,
    mark && at >= 0 ? at : view?.index,
    view?.slide,
    data.messages,
  );
  if (mark && mark.id === selected && at >= 0) {
    if (view?.line === mark.id && view.elapsed != null)
      mark.elapsed = Math.min(
        mark.duration,
        Math.max(mark.elapsed, view.elapsed),
      );
    if (!mark.ended || mark.elapsed < mark.duration) sheet.mark = mark;
  }
  return sheet;
}

// One serial writer per document. Collapse progress events while a large
// snapshot is in flight. Every sheet commit is a complete, atomic file.
export function trackLocal(sheet: Blueprint, io: DeviceIO) {
  let hadMark = !!sheet.mark;
  let prior = sheet.snapshot(),
    busy = false,
    full = false,
    position = false;
  async function write() {
    if (busy) return;
    busy = true;
    try {
      while (full || position) {
        const state = sheet.snapshot();
        const { drawing, selected, cloud, messages, presentation } = state;
        const { id, voiceKey, mark, view } = sheet;
        if (full) {
          full = false;
          const title = boardTitle(drawing, messages);
          const header = {
            title,
            cloud: cloud.id,
            synced: cloud.status === "saved",
            updated: Date.now(),
          };
          const data = {
            version: 1,
            id,
            voiceKey,
            sheet: sheet.serialize(),
            messages,
            selected,
            cloud,
            mark,
          };
          await io("save", id, { header, data });
          if (full) continue;
          if (sheet.snapshot().local !== "saved") sheet.localStatus("saved");
        }
        if (position) {
          position = false;
          const slide =
            presentation && view.slide
              ? { offset: view.slide.offset }
              : undefined;
          await io("position", id, {
            voiceKey,
            selected,
            line: mark?.id,
            elapsed: mark?.elapsed,
            draft: view.draft,
            graph: view.graph,
            index: view.scroll?.index ?? state.scrollTo?.index,
            slide,
          });
        }
      }
    } catch {
      full = true;
      if (sheet.snapshot().local !== "failed") sheet.localStatus("failed");
    } finally {
      busy = false;
    }
  }
  function schedule(snapshot: boolean) {
    const s = sheet.snapshot();
    if (
      s.local === "idle" &&
      !s.drawing.steps.length &&
      !s.messages.length &&
      !sheet.view.draft &&
      s.drawing.title === "Untitled sheet"
    )
      return;
    full ||= snapshot || (hadMark && !sheet.mark) || s.local === "idle";
    hadMark = !!sheet.mark;
    position = true;
    queueMicrotask(() => void write());
  }
  sheet.saveLocal = schedule;
  const remove = sheet.subscribe(() => {
    const s = sheet.snapshot(),
      p = prior;
    prior = s;
    if (
      s.drawing !== p.drawing ||
      s.messages !== p.messages ||
      s.answers !== p.answers ||
      s.cloud !== p.cloud ||
      s.presentation !== p.presentation
    )
      schedule(true);
    else if (s.selected !== p.selected) schedule(false);
  });
  if (prior.local === "idle") schedule(true);
  return () => {
    remove();
    sheet.saveLocal = undefined;
  };
}

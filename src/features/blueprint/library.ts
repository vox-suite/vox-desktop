import { z } from "zod";
import { platform } from "@/platform";
import { Blueprint, type SavedBlueprint } from "./document";

const path = "/v1/connector-accounts/blueprints";
const receipt = z.object({
  id: z.string().uuid(),
  revision: z.number().int().positive(),
});
const item = z.object({
  id: z.string().uuid(),
  title: z.string(),
  updated: z.string(),
  revision: z.number().int().positive().optional(),
});
export type LibraryItem = z.infer<typeof item>;
export async function listSheets() {
  const response = await platform().http.request({ method: "GET", path });
  return z
    .object({ sheets: z.array(item) })
    .parse(response)
    .sheets.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
}
const resume = z.object({
  selected: z.string().optional(),
  index: z.number().nonnegative().int().optional(),
  offset: z.number().finite().nonnegative().optional(),
});
function position(store: Blueprint) {
  const { drawing, selected, presentation, scrollTo } = store.snapshot();
  const index = store.view.scroll?.index ?? scrollTo?.index;
  return {
    selected:
      selected && drawing.steps.some((row) => row.id === selected)
        ? selected
        : undefined,
    index: index != null && drawing.steps[index] ? index : undefined,
    offset: presentation
      ? Math.max(0, store.view.slide?.offset ?? 0)
      : undefined,
  };
}
export async function deleteSheet(id: string, revision: number) {
  const result = await platform().http.request({
    method: "DELETE",
    path: path + "/" + z.string().uuid().parse(id),
    query: { revision: String(z.number().int().positive().parse(revision)) },
  });
  z.object({ deleted: z.literal(id) }).parse(result);
}
export async function openSheet(id: string, existing?: Blueprint) {
  const response = await platform().http.request({
    method: "GET",
    path: path + "/" + id,
    timeoutMs: 30000,
  });
  const data = receipt
    .extend({ document: z.object({}).passthrough(), resume: resume.nullish() })
    .parse(response);
  if (data.id !== id) throw Error("Wrong sheet");
  const store = new Blueprint(existing?.id);
  const current = (existing ?? store).snapshot();
  if (
    existing &&
    (current.cloud.id !== id ||
      current.cloud.status !== "saved" ||
      current.busy ||
      current.cloud.revision >= data.revision)
  )
    return existing;
  const view = data.resume;
  store.restore(data.document);
  store.mark = undefined;
  store.view.slide = null;
  store.view.scroll = null;
  store.recoverView(
    view?.selected ?? null,
    view?.index,
    view?.offset != null ? { offset: view.offset } : undefined,
    store.snapshot().messages,
  );
  store.localStatus("idle");
  store.sync({ id: data.id, revision: data.revision, status: "saved" });
  return store;
}

// A single writer per open document survives panel toggles and session switches.
// Retry the same immutable request first if a response was lost after commit.
export function autosave(store: Blueprint) {
  let previous = store.snapshot();
  let pending:
    | {
        operation_id: string;
        document: SavedBlueprint & { resume: ReturnType<typeof position> };
      }
    | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastPosition = JSON.stringify(position(store));
  let writing = false,
    dirty = previous.cloud.status === "failed",
    stopped = false;
  async function flush() {
    if (writing || stopped) return;
    writing = true;
    try {
      while (!stopped && (dirty || pending)) {
        if (!pending) {
          pending = {
            operation_id: crypto.randomUUID(),
            document: { ...store.serialize(), resume: position(store) },
          };
          lastPosition = JSON.stringify(pending.document.resume);
          dirty = false;
        }
        const { id, revision } = store.snapshot().cloud;
        store.sync({ id, revision, status: "saving" });
        const result = receipt.parse(
          await platform().http.request({
            method: "POST",
            path,
            body: { id, revision, ...pending },
            timeoutMs: 30000,
          }),
        );
        if (stopped) return;
        if (id && result.id !== id) throw Error("Wrong sheet");
        pending = undefined;
        store.sync({ ...result, status: dirty ? "saving" : "saved" });
      }
    } catch (error) {
      if (!stopped)
        store.sync({
          ...store.snapshot().cloud,
          status: String(error).includes("409") ? "conflict" : "failed",
        });
    } finally {
      writing = false;
    }
  }
  const remove = store.subscribe(() => {
    const current = store.snapshot();
    const changed =
      previous.drawing !== current.drawing ||
      previous.messages !== current.messages ||
      previous.answers !== current.answers;
    const prior = previous;
    previous = current;
    if (!changed) {
      if (
        current.selected !== prior.selected ||
        current.presentation !== prior.presentation
      )
        store.savePosition?.();
      return;
    }
    dirty = true;
    if (current.cloud.status !== "conflict") void flush();
  });
  store.savePosition = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const s = store.snapshot();
      if (
        stopped ||
        !s.cloud.id ||
        s.cloud.status !== "saved" ||
        JSON.stringify(position(store)) === lastPosition
      )
        return;
      dirty = true;
      void flush();
    }, 650);
  };
  store.retrySave = () => {
    if (store.snapshot().cloud.status === "conflict") {
      // Preserve the remote version and fork the latest local state only on request.
      pending = undefined;
      dirty = true;
      store.sync({ id: null, revision: 0, status: "saving" });
    }
    void flush();
  };
  const retry = () => {
    if (store.snapshot().cloud.status === "failed") void flush();
  };
  window.addEventListener("online", retry);
  // A failed local draft may predate cloud storage. Reopening it retries once.
  if (dirty) queueMicrotask(retry);
  return () => {
    stopped = true;
    clearTimeout(timer);
    store.savePosition = undefined;
    remove();
    window.removeEventListener("online", retry);
    store.retrySave = undefined;
  };
}

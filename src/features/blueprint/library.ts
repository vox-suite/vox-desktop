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
});
export type LibraryItem = z.infer<typeof item>;
export async function listSheets() {
  const response = await platform().http.request({ method: "GET", path });
  return z
    .object({ sheets: z.array(item) })
    .parse(response)
    .sheets.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
}
export async function openSheet(id: string) {
  const response = await platform().http.request({
    method: "GET",
    path: path + "/" + id,
    timeoutMs: 30000,
  });
  const data = receipt
    .extend({ document: z.object({}).passthrough() })
    .parse(response);
  if (data.id !== id) throw Error("Wrong sheet");
  const store = new Blueprint();
  store.restore(data.document);
  store.sync({ id: data.id, revision: data.revision, status: "saved" });
  return store;
}

// A single writer per open document survives panel toggles and session switches.
// Retry the same immutable request first if a response was lost after commit.
export function autosave(store: Blueprint) {
  let previous = store.snapshot();
  let pending: { operation_id: string; document: SavedBlueprint } | undefined;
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
            document: store.serialize(),
          };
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
    previous = current;
    if (!changed) return;
    dirty = true;
    if (current.cloud.status !== "conflict") void flush();
  });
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
  return () => {
    stopped = true;
    remove();
    window.removeEventListener("online", retry);
    store.retrySave = undefined;
  };
}

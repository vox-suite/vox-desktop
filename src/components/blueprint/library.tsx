import { useState, useEffect } from "react";
import {
  ArrowUpRight,
  DraftingCompass,
  FilePenLine,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  PageContainer,
  PageBody,
  PageHeader,
} from "@/components/ui/page-container";
import { useDrawing } from "@/features/blueprint/session";
import {
  localList,
  reopen,
  type LocalItem,
} from "@/features/blueprint/recovery";
import type { Blueprint } from "@/features/blueprint/document";
import {
  listSheets,
  deleteSheet,
  openSheet,
  type LibraryItem,
} from "@/features/blueprint/library";
import { boardTitle } from "@/features/blueprint/title";

function Compass() {
  return (
    <svg
      className="bp-compass"
      viewBox="0 0 260 170"
      fill="none"
      stroke="currentColor"
      aria-hidden
    >
      <g opacity=".38" strokeWidth=".8">
        <path
          d="M10 121H250M30 88H230M131 6V152M47 136L212 51"
          strokeDasharray="5 4"
        />
        <ellipse cx="131" cy="121" rx="74" ry="25" />
        <ellipse cx="131" cy="121" rx="54" ry="18" strokeDasharray="3 4" />
        <path d="M56 121v28m150-28v28M56 142H206M59 139l-6 6m150 0 6-6" />
      </g>
      <g strokeWidth="2" strokeLinejoin="round">
        <path d="M164 22v-9h7v10M158 40l-27 81 36-73m6-5 28 72 6 7-2-13-24-75M139 78h59m-61-4v8m63-8v8m-35-10v12h5V72z" />
        <circle cx="169" cy="34" r="13" />
        <circle cx="169" cy="34" r="5" />
        <path
          d="M81 103c-43 14-23 42 50 43 36 0 75-9 75-25"
          stroke="var(--vox-action)"
          strokeWidth="3"
        />
      </g>
      <circle cx="131" cy="121" r="3" fill="var(--vox-action)" />
    </svg>
  );
}
export function BlueprintLibrary({
  enter,
  notice,
}: {
  notice?: string;
  enter: (doc?: Blueprint) => void;
}) {
  const { sessions } = useDrawing();
  const device = sessions?.device;
  const [error, setError] = useState("");
  const [remote, setRemote] = useState<LibraryItem[]>([]);
  const cloud = sessions?.persistent;
  const [ready, setReady] = useState(false);
  const [refresh, reload] = useState(0);
  const [target, confirm] = useState<{
    id: string;
    title: string;
    remote?: string;
    revision?: number;
  }>();
  const [removing, setRemoving] = useState(false);
  const [failure, fail] = useState("");
  function retry() {
    setError("");
    setReady(false);
    reload((i) => i + 1);
  }
  useEffect(() => {
    const focus = () => {
      if (!target && !busy) retry();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", focus);
    };
  });

  useEffect(() => {
    if (!cloud) return;
    let active = true;
    void listSheets()
      .then((sheets) => {
        if (active) {
          setRemote(sheets);
          setReady(true);
          setError("");
        }
      })
      .catch(() => {
        if (active)
          setError(
            device
              ? "Cloud sync is unavailable. You can still open local blueprints."
              : "Couldn’t load your cloud blueprints.",
          );
      });
    return () => {
      active = false;
    };
  }, [cloud, device, refresh]);
  const [saved, setSaved] = useState<LocalItem[]>([]);
  const [loading, setLoading] = useState(!!device);
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!device) return;
    let alive = true;
    void localList(device)
      .then((list) => {
        if (alive) setSaved(list);
      })
      .catch(() => {
        if (alive) setError("Couldn’t load saved blueprints on this Mac.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [device]);
  const rows = new Map(
    saved.map(({ id, title, updated }) => [
      id,
      { id, title, updated, detail: "" },
    ]),
  );
  for (const item of sessions?.items ?? []) {
    const s = item.snapshot();
    if (
      !s.drawing.steps.length &&
      !s.messages.length &&
      !item.view.draft &&
      !rows.has(item.id)
    )
      continue;
    rows.set(item.id, {
      id: item.id,
      title: boardTitle(s.drawing, s.messages),
      updated: rows.get(item.id)?.updated ?? 0,
      detail:
        s.messages.find((m) => m.from === "user")?.text ?? item.view.draft,
    });
  }
  const linked = new Set([
    ...saved.map((r) => r.cloud),
    ...(sessions?.items ?? []).map((doc) => doc.snapshot().cloud.id),
  ]);
  function link(id: string) {
    if (id.startsWith("remote:")) return id.slice(7);
    return (
      sessions?.items.find((doc) => doc.id === id)?.snapshot().cloud.id ??
      saved.find((item) => item.id === id)?.cloud ??
      undefined
    );
  }
  // Retain failed/offline drafts. Only suppress clean local mirrors when
  // a complete authenticated library confirms the sheet is gone.
  if (ready)
    for (const [id, row] of rows) {
      const key = link(id);
      if (!key) continue;
      const state = sessions?.items.find((doc) => doc.id === id)?.snapshot();
      const clean = state
        ? state.cloud.status === "saved"
        : saved.find((item) => item.id === id)?.synced;
      const live = remote.find((item) => item.id === key);
      if (clean && !live) rows.delete(id);
      else if (clean && live)
        rows.set(id, {
          ...row,
          title: ["Untitled sheet", "Whiteboard", ""].includes(live.title)
            ? row.title
            : live.title,
          updated: Date.parse(live.updated),
        });
    }
  for (const row of remote) {
    if (linked.has(row.id)) continue;
    const id = "remote:" + row.id;
    rows.set(id, {
      id,
      title: row.title,
      updated: Date.parse(row.updated),
      detail: "",
    });
  }
  async function choose(id: string) {
    setBusy(id);
    try {
      if (id.startsWith("remote:")) {
        enter(await openSheet(id.slice(7)));
        return;
      }
      const local =
        sessions?.items.find((doc) => doc.id === id) ??
        (device ? await reopen(device, id) : undefined);
      if (!local) throw Error();
      const state = local.snapshot();
      if (
        cloud &&
        state.cloud.id &&
        state.cloud.status === "saved" &&
        !state.busy
      ) {
        try {
          enter(await openSheet(state.cloud.id, local));
          return;
        } catch (e) {
          if (String(e).includes("404")) {
            retry();
            setBusy("");
            setError("This blueprint has been deleted.");
            return;
          }
          local.notice("Showing the local copy. Cloud sync is unavailable.");
        }
      }
      if (state.cloud.status === "failed") local.retrySave?.();
      enter(local);
    } catch {
      setError(
        "Couldn’t open this blueprint. Your other blueprints are available.",
      );
      setBusy("");
    }
  }
  async function remove() {
    if (!target || removing) return;
    const { id, remote: key, revision } = target;
    const doc = sessions?.items.find((item) => item.id === id);
    const state = doc?.snapshot();
    if (state?.busy || state?.cloud.status === "saving" || link(id) !== key) {
      fail("The sheet changed. Close this dialog and try again.");
      return;
    }
    setRemoving(true);
    try {
      if (key) {
        if (!ready || !revision) throw Error("unavailable");
        await deleteSheet(key, revision);
        setRemote((old) => old.filter((item) => item.id !== key));
      }
      if (device && !id.startsWith("remote:")) await device("delete", id);
      sessions?.remove(id);
      setSaved((old) => old.filter((item) => item.id !== id));
      confirm(undefined);
    } catch (e) {
      fail(
        String(e).includes("409")
          ? "A newer version exists. Cancel and reopen the sheet before deleting."
          : "Couldn’t delete this blueprint. Check the connection and try again.",
      );
      reload((n) => n + 1);
    } finally {
      setRemoving(false);
    }
  }
  const filtered = [...rows.values()]
    .sort((a, b) => b.updated - a.updated)
    .filter((r) => r.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <PageContainer className="vox-canvas-panel bp-page">
      <PageHeader>
        <h1 className="vox-page-title">Blueprints</h1>
        <Button
          size="sm"
          variant="glass"
          disabled={!!busy}
          onClick={() => enter()}
        >
          <Plus />
          New blueprint
        </Button>
      </PageHeader>
      <PageBody className="no-drag">
        <div className="bp-library">
          {notice && (
            <p role="status" className="mb-3">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-warning">
              {error}{" "}
              <Button size="xs" variant="ghost" onClick={retry}>
                Retry
              </Button>
            </p>
          )}
          {loading || (cloud && !ready && !rows.size && !error) ? (
            <p role="status">Opening library…</p>
          ) : !rows.size && error ? null : !rows.size ? (
            <div className="bp-library-empty">
              <Compass />
              <h2>Your first blueprint</h2>
              <p>Start with a sketch, an equation or a question.</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h2>Recent</h2>
                {rows.size > 5 && (
                  <label className="flex items-center gap-2 rounded-lg border px-3 py-2 focus-within:border-ring">
                    <Search size={15} />
                    <input
                      type="search"
                      aria-label="Search blueprints"
                      placeholder="Search blueprints"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      className="w-40 bg-transparent text-sm outline-none"
                    />
                  </label>
                )}
              </div>
              <ul>
                {filtered.map(({ id, title, updated, detail }) => (
                  <li key={id} className="flex items-center gap-1 border-b">
                    <button
                      className="bp-library-row min-w-0 flex-1"
                      onClick={() => void choose(id)}
                      disabled={!!busy}
                    >
                      <span className="bp-library-icon">
                        {detail ? (
                          <FilePenLine size={21} />
                        ) : (
                          <DraftingCompass size={21} />
                        )}
                      </span>
                      <span className="grid min-w-0 gap-1 text-left">
                        <strong className="truncate">{title}</strong>
                        {detail && detail !== title && (
                          <small className="truncate">{detail}</small>
                        )}
                      </span>
                      <small>
                        {busy === id
                          ? "Opening…"
                          : updated
                            ? new Date(updated).toLocaleDateString(undefined, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })
                            : "Just now"}
                      </small>
                      <ArrowUpRight size={16} />
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${title}`}
                      disabled={!!busy || (!!link(id) && !ready)}
                      onClick={() => {
                        const key = link(id);
                        fail("");
                        confirm({
                          id,
                          title,
                          remote: key,
                          revision: remote.find((item) => item.id === key)
                            ?.revision,
                        });
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
              {!filtered.length && <p>No blueprints found.</p>}
            </>
          )}
        </div>
        <Dialog
          open={!!target}
          onOpenChange={(open) => {
            if (!open && !removing) confirm(undefined);
          }}
        >
          <DialogContent className="no-drag">
            <DialogTitle>Delete blueprint?</DialogTitle>
            <DialogDescription className="break-words">
              Delete “{target?.title}” and its conversation{" "}
              {target?.remote ? "from your synced library" : "from this device"}
              ? This can’t be undone.
            </DialogDescription>
            {failure && (
              <p role="alert" className="text-sm text-warning">
                {failure}
              </p>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={removing}
                onClick={() => confirm(undefined)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={removing || !!failure}
                onClick={() => void remove()}
              >
                {removing ? "Deleting…" : "Delete"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PageBody>
    </PageContainer>
  );
}

import type { Meeting, MeetingSummary, MeetingsPort } from "./types.ts";
const PAGE_SIZE = 20;
const empty = () => ({
  items: [] as MeetingSummary[],
  search: "",
  pending: [] as MeetingSummary[],
  loaded: false,
  listLoading: false,
  hasMore: false,
  selectedId: null as string | null,
  referenceMs: undefined as number | undefined,
  detail: null as Meeting | null,
  detailLoading: false,
  error: "",
  detailError: "",
  notice: "",
  busy: null as string | null,
});
export type MeetingLibraryState = ReturnType<typeof empty>;
export class MeetingLibrary {
  private state = empty();
  private listeners = new Set<() => void>();
  private port: MeetingsPort;
  private active = true;
  private detailEpoch = 0;
  private listEpoch = 0;
  private offset = 0;
  private pendingEpoch = 0;
  private localPendingIds = new Set<string>();
  private refreshQueued = false;
  constructor(port: MeetingsPort) {
    this.port = port;
  }
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private patch(next: Partial<MeetingLibraryState>) {
    if (!this.active) return;
    this.state = { ...this.state, ...next };
    this.listeners.forEach((fn) => fn());
  }
  close() {
    this.active = false;
    this.detailEpoch++;
    this.listEpoch++;
    this.state = empty();
    this.listeners.forEach((fn) => fn());
    this.listeners.clear();
  }
  async load() {
    if (this.active && !this.state.loaded && !this.state.listLoading)
      await this.fetchPage(true);
  }
  async refresh() {
    if (!this.active) return;
    void this.refreshPending();
    if (this.state.listLoading) {
      this.refreshQueued = true;
      return;
    }
    await this.fetchPage(true);
  }
  private async refreshPending() {
    const epoch = ++this.pendingEpoch;
    const pending = await this.port.pending?.().catch(() => undefined);
    if (!pending || epoch !== this.pendingEpoch) return;
    const current = new Map(pending.map((meeting) => [meeting.id, meeting]));
    this.localPendingIds = new Set(current.keys());
    const saved = new Map(
      this.state.items.map((meeting) => [meeting.id, meeting]),
    );
    for (const previous of this.state.pending) {
      const published = saved.get(previous.id);
      // Keep the row until a cloud page acknowledges its replacement.
      if (
        !current.has(previous.id) &&
        (!published || published.revision < previous.revision)
      )
        current.set(previous.id, previous);
    }
    this.patch({ pending: [...current.values()] });
  }
  async setSearch(value: string) {
    if (!this.active || value === this.state.search) return;
    this.patch({ search: value, items: [], hasMore: false });
    await this.fetchPage(true);
  }
  async loadMore() {
    if (this.active && this.state.hasMore && !this.state.listLoading)
      await this.fetchPage(false);
  }
  private async fetchPage(reset: boolean) {
    const epoch = ++this.listEpoch;
    this.patch({ listLoading: true, error: "" });
    const offset = reset ? 0 : this.offset;
    try {
      const items = await this.port.list(
        offset,
        PAGE_SIZE,
        this.state.search || undefined,
      );
      if (!this.active || epoch !== this.listEpoch) return;
      this.offset = offset + items.length;
      const merged = new Map(
        (reset ? [] : this.state.items).map((m) => [m.id, m]),
      );
      items.forEach((m) => merged.set(m.id, m));
      this.patch({
        items: [...merged.values()],
        pending: this.state.pending.filter((meeting) => {
          const saved = merged.get(meeting.id);
          return (
            this.localPendingIds.has(meeting.id) ||
            !saved ||
            saved.revision < meeting.revision
          );
        }),
        loaded: true,
        hasMore: items.length === PAGE_SIZE,
      });
    } catch (error) {
      this.patch({ error: String(error), loaded: true });
    } finally {
      if (epoch === this.listEpoch) {
        this.patch({ listLoading: false });
        if (this.refreshQueued) {
          this.refreshQueued = false;
          void this.refresh();
        }
      }
    }
  }
  deselect() {
    this.detailEpoch++;
    this.patch({
      selectedId: null,
      detail: null,
      detailLoading: false,
      detailError: "",
    });
  }
  async select(id: string, referenceMs?: number) {
    if (!this.active) return;
    const epoch = ++this.detailEpoch;
    this.patch({
      selectedId: id,
      referenceMs,
      detail: null,
      detailLoading: true,
      detailError: "",
      notice: "",
    });
    try {
      const m = await this.port.get(id);
      if (!this.active || epoch !== this.detailEpoch) return;
      this.patch({ detail: m });
    } catch (error) {
      if (epoch === this.detailEpoch)
        this.patch({ detailError: String(error) });
    } finally {
      if (epoch === this.detailEpoch) this.patch({ detailLoading: false });
    }
  }
  async reloadSelected() {
    const id = this.state.selectedId;
    if (!this.active || !id) return;
    if (!this.state.detail) return this.select(id, this.state.referenceMs);
    const epoch = ++this.detailEpoch;
    try {
      const m = await this.port.get(id);
      if (this.active && epoch === this.detailEpoch) this.patch({ detail: m });
    } catch (error) {
      if (this.active && epoch === this.detailEpoch)
        this.patch({
          notice: `Could not refresh this meeting: ${String(error)}`,
        });
    }
  }
  async exportText() {
    const m = this.state.detail;
    if (!this.active || !m || this.state.busy) return;
    this.patch({ busy: "export", detailError: "" });
    try {
      if (await this.port.exportText(m.id))
        this.patch({ notice: "Saved a text copy of this meeting." });
    } catch (error) {
      if (this.state.selectedId === m.id)
        this.patch({ detailError: String(error) });
    } finally {
      this.patch({ busy: null });
    }
  }
}

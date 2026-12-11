import type { Meeting, MeetingSummary, MeetingsPort } from "./types.ts";
const PAGE_SIZE = 20;
const empty = () => ({
  items: [] as MeetingSummary[],
  loaded: false,
  listLoading: false,
  hasMore: false,
  selectedId: null as string | null,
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
    if (this.active && !this.state.listLoading) await this.fetchPage(true);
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
      const items = await this.port.list(offset, PAGE_SIZE);
      if (!this.active || epoch !== this.listEpoch) return;
      this.offset = offset + items.length;
      const merged = new Map(
        (reset ? [] : this.state.items).map((m) => [m.id, m]),
      );
      items.forEach((m) => merged.set(m.id, m));
      this.patch({
        items: [...merged.values()],
        loaded: true,
        hasMore: items.length === PAGE_SIZE,
      });
    } catch (error) {
      this.patch({ error: String(error), loaded: true });
    } finally {
      if (epoch === this.listEpoch) this.patch({ listLoading: false });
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
  async select(id: string) {
    if (!this.active) return;
    const epoch = ++this.detailEpoch;
    this.patch({
      selectedId: id,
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
    if (!this.state.detail) return this.select(id);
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

import { z } from "zod";
import type { Mark } from "./board";
import type { Blueprint } from "./document";

const privateBoards = new WeakSet<Blueprint>();
const review = z.object({
  status: z.enum(["correct", "mistake", "unfinished", "unclear"]),
  latex: z.string().max(384),
  hint: z.string().max(380),
});
export type Review = z.infer<typeof review>;
export type Check = { id: string; png: string };
export type Receipt = {
  type: "blueprint_review";
  id: string;
  revision: number;
  token: string;
  review: unknown;
  spoken: boolean;
};
export type Reading =
  "off" | "ready" | "writing" | "checking" | "failed" | Review;

// Paint just the learner's paths on white paper. No screenshot, grid,
// underlying solution, session text or agent annotation enters the image.
function raster(strokes: Mark[]) {
  const lines = strokes.flatMap((m) =>
    m.shape[0] === "stroke" ? [m.shape[1]] : [],
  );
  const xs = lines.flat().map((p) => p[0]),
    ys = lines.flat().map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  if (Math.max(w, h) < 4) return;
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 384;
  const c = canvas.getContext("2d", { alpha: false });
  if (!c) throw Error("No drawing context");
  c.fillStyle = "white";
  c.fillRect(0, 0, 768, 384);
  const scale = Math.min(720 / Math.max(1, w), 336 / Math.max(1, h), 5);
  c.translate((768 - w * scale) / 2, (384 - h * scale) / 2);
  c.scale(scale, scale);
  c.translate(-x, -y);
  c.lineWidth = Math.max(1.8, 2 / scale);
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = "black";
  for (const line of lines) {
    c.beginPath();
    c.moveTo(...line[0]);
    for (const point of line.slice(1)) c.lineTo(...point);
    c.stroke();
  }
  const png = canvas.toDataURL("image/png").split(",")[1];
  if (!png || png.length > 110000) throw Error("Image too large");
  return png;
}

// Lives only for one voice connection and sheet. Debounce after pen-up,
// cancel at pen-down and check the receipt again before showing anything.
export class PenReview {
  private reading: Reading = "off";
  private key = "";
  private active = "";
  private timer?: ReturnType<typeof setTimeout>;
  private listeners = new Set<() => void>();
  private transmit?: (check?: Check) => Promise<void>;
  private lastRun = 0;
  private lastCompleted = "";
  private store: Blueprint;
  constructor(store: Blueprint) {
    this.store = store;
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.reading;
  private show(state: Reading) {
    this.reading = state;
    this.listeners.forEach((f) => f());
  }
  private cancel() {
    clearTimeout(this.timer);
    if (this.active) void this.transmit?.().catch(() => {});
    this.active = "";
  }
  close = () => {
    this.cancel();
    this.transmit = undefined;
    this.key = "";
    this.lastCompleted = "";
    this.show("off");
  };
  private initial = new Set<string>();
  begin() {
    if (privateBoards.has(this.store)) return;
    // A restored board stays private until the learner adds new ink.
    this.initial = new Set(
      this.store
        .snapshot()
        .drawing.steps.flatMap((s) => s.marks?.map((m) => m.part) ?? []),
    );
    this.show("ready");
    this.refresh();
  }
  toggle = () => {
    if (this.reading !== "off") {
      this.cancel();
      this.key = "";
      privateBoards.add(this.store);
      this.show("off");
      void this.transmit?.().catch(() => {});
      return;
    }
    privateBoards.delete(this.store);
    this.initial.clear();
    this.show("ready");
    this.refresh();
  };
  retry = () => {
    this.lastCompleted = "";
    this.key = "";
    this.refresh();
  };
  sync = (transmit: (check?: Check) => Promise<void>) => {
    this.transmit = transmit;
    this.refresh();
  };
  private refresh() {
    if (this.reading === "off" || !this.transmit) return;
    const { tool, selected, writing, revision, token, drawing } =
      this.store.snapshot();
    if (!tool || !selected) {
      this.cancel();
      this.key = "";
      this.show("ready");
      return;
    }
    const key = token + ":" + revision + ":" + writing;
    if (this.key === key) return;
    this.key = key;
    this.cancel();
    if (writing) {
      this.show("writing");
      return;
    }
    const row = drawing.steps.find((s) => s.id === selected);
    const marks = row?.marks?.filter((m) => m.shape[0] === "stroke") ?? [];
    if (!marks.length || marks.every((m) => this.initial.has(m.part))) {
      this.lastCompleted = "";
      this.show("ready");
      return;
    }
    const fingerprint = JSON.stringify([
      selected,
      row?.math,
      row?.label,
      marks.map((m) => m.part),
    ]);
    if (this.lastCompleted === fingerprint && typeof this.reading === "object")
      return;
    this.show("writing");
    this.timer = setTimeout(
      () => {
        if (key !== this.key) return;
        const id = crypto.randomUUID();
        try {
          const png = raster(marks);
          if (!png) {
            this.show("ready");
            return;
          }
          this.lastRun = Date.now();
          this.active = id;
          this.lastCompleted = fingerprint;
          this.show("checking");
          this.timer = setTimeout(() => this.fail(id), 21000);
          void this.transmit?.({ id, png }).catch(() => this.fail(id));
        } catch {
          this.show("failed");
        }
      },
      Math.max(1350, this.lastRun + 3200 - Date.now()),
    );
  }
  private fail(id: string) {
    if (this.active !== id) return;
    this.cancel();
    this.show("failed");
  }
  receive(packet: Receipt) {
    const { token, revision, writing } = this.store.snapshot();
    if (
      !this.active ||
      this.active !== packet.id ||
      packet.token !== token ||
      packet.revision !== revision ||
      writing
    )
      return;
    this.active = "";
    clearTimeout(this.timer);
    const result = review.safeParse(packet.review);
    if (!result.success) {
      this.show("failed");
      return;
    }
    if (result.data.status === "correct" || result.data.status === "mistake")
      this.store.nameFromInk(result.data.latex);
    if (result.data.status === "unfinished" && !result.data.latex) {
      this.show("ready");
      return;
    }
    this.show(result.data);
    if (["mistake", "correct"].includes(result.data.status)) {
      this.store.record("user", result.data.latex);
      this.store.record("vox", result.data.hint);
    }
  }
}

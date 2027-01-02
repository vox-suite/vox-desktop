import {
  annotate,
  annotations,
  tools,
  isInk,
  author,
  penBounds,
  type Mark,
} from "./board.ts";
import { arrange } from "./scroll.ts";
import type { Bookmark } from "./bookmark.ts";
import { sceneSchema, type Scene } from "./scene.ts";
import { MAX_ROWS, sheetRows } from "./sheets.ts";
import { z } from "zod";
import katex from "katex";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
const label = z.string().trim().min(1).max(160);
const sketch = z
  .array(
    z
      .array(z.tuple([z.number().min(0).max(600), z.number().min(0).max(240)]))
      .min(2)
      .max(48),
  )
  .max(16);
const content = {
  id,
  label,
  question: z.boolean().optional(),
  math: z.string().max(256).optional(),
  note: z.string().max(520).optional(),
  sketch: sketch.optional(),
  scene: sceneSchema.optional(),
};
const playback = z.strictObject({
  kind: z.literal("playback"),
  fps: z.number().int().min(1).max(30).optional(),
  ms: z.number().int().min(250).max(60000).optional(),
  text_ms: z.number().int().min(0).max(60000).optional(),
  line: z.number().int().min(1).max(MAX_ROWS).optional(),
  play: z.boolean().optional(),
});
type Playback = z.infer<typeof playback>;
const action = z.discriminatedUnion("kind", [
  ...tools,
  playback,
  z.strictObject({
    kind: z.literal("sheet"),
    topic: z.enum(["integrals", "engine"]),
    count: z.number().int().positive().max(MAX_ROWS),
  }),
  z.strictObject({
    kind: z.literal("focus"),
    line: z.number().int().positive().max(MAX_ROWS),
  }),
  z.strictObject({ kind: z.literal("add"), ...content }),
  z.strictObject({ kind: z.literal("edit"), ...content }),
  z.strictObject({ kind: z.literal("title"), label }),
  z.strictObject({ kind: z.literal("remove"), id }),
  z.strictObject({ kind: z.literal("connect"), from: id, to: id }),
  z.strictObject({ kind: z.literal("disconnect"), from: id, to: id }),
  z.strictObject({ kind: z.literal("below"), id, anchor: id }),
  z.strictObject({ kind: z.literal("undo") }),
  z.strictObject({ kind: z.literal("redo") }),
]);
export const responseSchema = z.strictObject({
  token: z.string().uuid(),
  operations: z.array(action).max(64),
});
type Move = { kind: "move"; id: string; x: number; y: number };
export type Edit = z.infer<typeof action> | Move | { kind: "clear" };
export type Step = {
  marks?: Mark[];
  id: string;
  label: string;
  question?: boolean;
  math?: string;
  note?: string;
  angle?: number;
  ms?: number;
  text_ms?: number;
  sketch?: z.infer<typeof sketch>;
  scene?: Scene;
  x: number;
  y: number;
};
export type Drawing = {
  fps?: number;
  title: string;
  steps: Step[];
  links: { from: string; to: string }[];
};
const review = z.discriminatedUnion("correct", [
  z.strictObject({
    correct: z.literal(true),
    explanation: z.string().trim().min(1).max(700),
  }),
  z.strictObject({
    correct: z.literal(false),
    explanation: z.string().trim().min(1).max(700),
    correction: z.string().trim().min(1).max(400),
  }),
]);
const submission = z.strictObject({
  answer: z
    .string()
    .max(1000)
    .refine((v) => !!v.trim()),
  review: review.optional(),
});
const savedStep = z.strictObject({
  ...content,
  marks: annotations.optional(),
  x: z.number(),
  y: z.number(),
  angle: z.number().optional(),
  ms: playback.shape.ms,
  text_ms: playback.shape.text_ms,
});
const saved = z.strictObject({
  drawing: z.strictObject({
    title: label,
    fps: playback.shape.fps,
    steps: z.array(savedStep).max(MAX_ROWS),
    links: z.array(z.strictObject({ from: id, to: id })).max(80),
  }),
  answers: z.array(z.tuple([id, submission])).max(MAX_ROWS),
  messages: z.array(
    z.strictObject({
      from: z.enum(["user", "vox"]),
      text: z.string().max(4096),
    }),
  ),
});
export type SavedBlueprint = z.infer<typeof saved>;
type Request = (
  message: string,
  context: ReturnType<Blueprint["context"]> & { review?: string },
) => Promise<{ reply: string; blueprint?: unknown; review?: unknown }>;
const blank: Drawing = { title: "Untitled sheet", steps: [], links: [] };
export const podcast: Edit[] = [
  { kind: "title", label: "Podcast launch" },
  { kind: "add", id: "research", label: "Research the story" },
  { kind: "add", id: "record", label: "Record the episode" },
  { kind: "add", id: "edit", label: "Edit the audio" },
  { kind: "add", id: "publish", label: "Publish 🚀" },
  { kind: "connect", from: "research", to: "record" },
  { kind: "connect", from: "record", to: "edit" },
  { kind: "connect", from: "edit", to: "publish" },
];

export function typeset(source: string) {
  if (
    source.length > 256 ||
    /\\(?:[egx]?def|let|futurelet|(?:re)?newcommand|providecommand|html|href|url|includegraphics|require|global|csname)/.test(
      source,
    )
  )
    throw Error("Unsupported equation");
  return katex.renderToString(source, {
    trust: false,
    strict: "error",
    maxSize: 6,
    maxExpand: 100,
    throwOnError: true,
  });
}
function place(steps: Step[], index: number) {
  // Alternate direction on each row so that sequential steps stay close.
  for (let i = index; ; i++) {
    const row = Math.floor(i / 3);
    const x = (row % 2 ? 2 - (i % 3) : i % 3) * 292,
      y = row * 178;
    if (
      !steps.some(
        (step) => Math.abs(step.x - x) < 246 && Math.abs(step.y - y) < 138,
      )
    )
      return { x, y };
  }
}
function change(d: Drawing, op: Edit): Drawing {
  const { steps, links } = d;
  const find = (key: string) => {
    const node = steps.find((s) => s.id === key);
    if (!node) throw Error("Step unavailable");
    return node;
  };
  if (isInk(op)) throw Error("Ink cannot be mixed with structural edits");
  switch (op.kind) {
    case "playback": {
      if (!steps.length || (op.line && op.line > steps.length))
        throw Error("Invalid slide");
      return {
        ...d,
        fps: op.fps ?? d.fps,
        steps:
          op.ms == null && op.text_ms == null
            ? steps
            : steps.map((s, i) =>
                op.line && op.line !== i + 1
                  ? s
                  : {
                      ...s,
                      ms: op.ms ?? s.ms,
                      text_ms: op.text_ms ?? s.text_ms,
                    },
              ),
      };
    }
    case "sheet": {
      if (steps.length + op.count > MAX_ROWS) throw Error("This sheet is full");
      const title =
        op.topic === "engine"
          ? "Four-stroke engine · 720° cycle"
          : "Integration · worked examples";
      return {
        ...d,
        title: steps.length || d.title !== blank.title ? d.title : title,
        steps: [...steps, ...sheetRows(op.topic, op.count, steps.length)],
      };
    }
    case "clear":
      return blank;
    case "title":
      return { ...d, title: op.label };
    case "add":
    case "edit": {
      if (op.math) typeset(op.math);
      const data = {
        label: op.label,
        question: op.question,
        math: op.math,
        note: op.note,
        sketch: op.sketch,
        scene: op.scene,
      };
      if (op.kind === "add") {
        if (steps.length >= MAX_ROWS || steps.some((s) => s.id === op.id))
          throw Error("Invalid step");
        return {
          ...d,
          steps: [
            ...steps,
            { id: op.id, ...data, ...place(steps, steps.length) },
          ],
        };
      }
      const target = find(op.id);
      return {
        ...d,
        steps: steps.map((s) =>
          s === target
            ? {
                ...s,
                ...data,
                // Adding an illustration must not erase the existing derivation.
                math:
                  op.math ??
                  (op.scene || op.sketch?.length ? s.math : undefined),
                note:
                  op.note ??
                  (op.scene || op.sketch?.length ? s.note : undefined),
                scene: op.scene ?? (op.sketch?.length ? undefined : s.scene),
                sketch: op.sketch ?? (op.scene ? undefined : s.sketch),
              }
            : s,
        ),
      };
    }
    case "move":
    case "below": {
      const target = find(op.id);
      const anchor = op.kind === "below" ? find(op.anchor) : null;
      if (anchor === target) throw Error("Choose another step");
      const point =
        op.kind === "move" ? op : { x: anchor!.x, y: anchor!.y + 178 };
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y))
        throw Error("Invalid position");
      return {
        ...d,
        steps: steps.map((s) =>
          s === target ? { ...s, x: point.x, y: point.y } : s,
        ),
      };
    }
    case "remove": {
      const target = find(op.id);
      return {
        ...d,
        steps: steps.filter((s) => s !== target),
        links: links.filter((l) => l.from !== op.id && l.to !== op.id),
      };
    }
    case "connect":
    case "disconnect": {
      const { from, to } = op;
      const existing = links.find((l) => l.from === from && l.to === to);
      if (find(from) === find(to) || !!existing !== (op.kind === "disconnect"))
        throw Error("Invalid connection");
      if (existing) return { ...d, links: links.filter((l) => l !== existing) };
      if (links.length >= 80) throw Error("Too many connections");
      return { ...d, links: [...links, { from, to }] };
    }
    default:
      throw Error("Undo or redo separately");
  }
}

// Each open sheet is scoped to the signed-in workspace. Selection and playback stay local.
export class Blueprint {
  retrySave?: () => void;
  sync = (cloud: typeof this.state.cloud) => this.update({ cloud });
  readonly drafts = new Map<string, string>();
  readonly id: string;
  constructor(id: string = crypto.randomUUID()) {
    this.id = id;
  }
  handoff?: string;
  mark?: Bookmark;
  savePosition?: () => void;
  saveLocal?: (full: boolean) => void;
  localStatus = (local: "idle" | "saved" | "failed") => this.update({ local });
  checkpoint(mark?: Bookmark) {
    this.mark = mark;
    this.saveLocal?.(true);
  }
  tick(id: string, elapsed: number, done: boolean) {
    const mark = this.mark;
    if (!mark || mark.id !== id) return;
    mark.elapsed = done
      ? mark.duration
      : Math.min(mark.duration, Math.max(mark.elapsed, elapsed));
    if (done && mark.ended) this.checkpoint();
    else this.saveLocal?.(false);
  }
  voiceKey = crypto.randomUUID();
  readonly view = {
    draft: "",
    graph: false,
    scroll: null as null | { request: { index: number } | null; index: number },
    slide: null as null | {
      command: Playback | null;
      offset: number;
    },
  };
  // Ephemeral UI bookmarks never invalidate an in-flight request or emit
  // a drawing revision for every scroll or animation tick.
  remember(patch: Partial<typeof this.view>) {
    Object.assign(this.view, patch);
    if ("scroll" in patch || "slide" in patch) this.savePosition?.();
    this.saveLocal?.(false);
  }
  endTutor() {
    this.voiceKey = crypto.randomUUID();
    this.checkpoint();
  }
  private past: Drawing[] = [];
  private future: Drawing[] = [];
  private listeners = new Set<() => void>();
  private requestId = 0;
  nameFromInk(latex: string) {
    const { drawing } = this.state;
    if (
      drawing.title !== blank.title ||
      drawing.steps[0]?.label !== "Whiteboard"
    )
      return;
    const name = latex
      .split("=")[0]
      .replace(/\\int\b/g, "∫ ")
      .replace(/\\([a-zA-Z]+)/g, "$1")
      .replace(/[{}$]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    if (name) this.update({ drawing: { ...drawing, title: name } }, true);
  }
  setTool = (tool: "pen" | "erase" | null) =>
    this.update({ tool, writing: false });
  setWriting = (writing: boolean) => {
    if (writing !== this.state.writing) this.update({ writing });
  };
  private state = {
    writing: false,
    tool: null as "pen" | "erase" | null,
    local: "idle" as "idle" | "saved" | "failed",
    scrollTo: null as null | { index: number },
    drawing: blank,
    cloud: {
      id: null as string | null,
      revision: 0,
      status: "empty" as "empty" | "saving" | "saved" | "failed" | "conflict",
    },
    answers: new Map<string, z.infer<typeof submission>>(),
    checking: new Set<string>(),
    messages: [] as SavedBlueprint["messages"],
    sheetKey: crypto.randomUUID(),
    presentation: null as Playback | null,
    revision: 0,
    selected: null as string | null,
    token: crypto.randomUUID() as string,
    notice: "",
    busy: false,
  };
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  private update(changes: Partial<typeof this.state>, inkOnly = false) {
    if (
      this.mark &&
      !inkOnly &&
      ((changes.drawing && changes.drawing !== this.state.drawing) ||
        ("selected" in changes && changes.selected !== this.state.selected))
    )
      this.mark = undefined;
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((fn) => fn());
  }
  serialize = (): SavedBlueprint => ({
    drawing: this.state.drawing,
    answers: [...this.state.answers],
    messages: this.state.messages,
  });
  restore = (value?: unknown) => {
    const data = saved.parse(
      value ?? { drawing: blank, answers: [], messages: [] },
    );
    const ids = new Set(data.drawing.steps.map((step) => step.id));
    if (
      ids.size !== data.drawing.steps.length ||
      data.drawing.links.some(
        (link) => !ids.has(link.from) || !ids.has(link.to),
      ) ||
      data.answers.some(
        ([key]) => !data.drawing.steps.some((s) => s.id === key && s.question),
      )
    )
      throw Error("Invalid Blueprint");
    for (const step of data.drawing.steps) if (step.math) typeset(step.math);
    this.drafts.clear();
    this.requestId++;
    this.past = [];
    this.future = [];
    this.update({
      drawing: data.drawing,
      answers: new Map(data.answers),
      messages: data.messages,
      checking: new Set(),
      selected: null,
      presentation: null,
      notice: "",
      busy: false,
      scrollTo: null,
      revision: 0,
      token: crypto.randomUUID(),
      sheetKey: crypto.randomUUID(),
    });
  };
  recoverView(
    selected: string | null,
    index: number | undefined,
    slide: { offset: number } | undefined,
    messages: SavedBlueprint["messages"],
  ) {
    const rows = this.state.drawing.steps;
    const presentation =
      slide && rows.length ? { kind: "playback" as const, play: false } : null;
    if (slide && presentation)
      this.view.slide = { command: presentation, ...slide };
    this.update({
      messages,
      presentation,
      selected: rows.some((s) => s.id === selected) ? selected : null,
      scrollTo: index != null && rows[index] ? { index } : null,
      local: "saved",
    });
  }
  record = (from: "user" | "vox", text: string) => {
    if (text.trim())
      this.update({
        messages: [...this.state.messages, { from, text: text.slice(0, 4096) }],
      });
  };
  async submit(key: string, answer: string, request: Request) {
    const { sheetKey, answers, checking, drawing } = this.state;
    const step = drawing.steps.find((s) => s.id === key);
    const prior = answers.get(key);
    if (
      !step?.question ||
      checking.has(key) ||
      prior?.review ||
      (prior && prior.answer !== answer) ||
      !submission.safeParse({ answer }).success
    )
      return;
    this.drafts.delete(key);
    const context = this.context(key);
    this.update({
      answers: new Map(answers).set(key, { answer }),
      checking: new Set(checking).add(key),
    });
    try {
      const result = await request(answer, { ...context, review: key });
      const receipt = responseSchema.parse(result.blueprint);
      if (
        receipt.token !== context.token ||
        receipt.operations.length ||
        sheetKey !== this.state.sheetKey
      )
        return;
      const verdict = review.parse(result.review);
      this.update({
        answers: new Map(this.state.answers).set(key, {
          answer,
          review: verdict,
        }),
      });
    } catch {
      // Keep the original locked. Only a retry of this exact submission is allowed.
    } finally {
      if (this.state.sheetKey === sheetKey) {
        const pending = new Set(this.state.checking);
        pending.delete(key);
        this.update({ checking: pending });
      }
    }
  }
  notice = (notice: string) => this.update({ notice });
  select = (selected: string | null) => {
    if (this.state.selected !== selected)
      this.update({ selected, token: crypto.randomUUID() });
  };
  invalidate = () => {
    this.requestId++;
    this.update({ token: crypto.randomUUID(), busy: false });
  };
  present = (active: boolean) => {
    const index = this.state.drawing.steps.findIndex(
      (s) => s.id === this.state.selected,
    );
    this.update({
      presentation: active ? { kind: "playback" } : null,
      scrollTo: !active && index >= 0 ? { index } : null,
      token: crypto.randomUUID(),
    });
  };
  focus = (index: number) => {
    const step = this.state.drawing.steps[index];
    if (!step) return false;
    this.update({
      selected: step.id,
      ...(this.state.presentation && {
        presentation: { kind: "playback" as const, line: index + 1 },
      }),
      scrollTo: { index },
      token: crypto.randomUUID(),
    });
    return true;
  };
  context = (selected = this.state.selected) => {
    const { drawing, token, revision } = this.state;
    // Keep voice frames bounded even on a 2,048-line sheet. Include the target first.
    const center = selected
      ? drawing.steps.findIndex((s) => s.id === selected)
      : drawing.steps.length - 1;
    const rows = [];
    for (let distance = 0; distance < 32; distance++) {
      if (drawing.steps[center - distance]) rows.push(center - distance);
      if (distance && drawing.steps[center + distance])
        rows.push(center + distance);
    }
    const steps = [];
    const bytes = (v: unknown) =>
      new TextEncoder().encode(JSON.stringify(v)).length;
    // Keep all turns in the local transcript, but bound the cost of each request.
    const recent: [string, string][] = [];
    for (const { from, text } of this.state.messages.slice(-8).reverse()) {
      let excerpt = text.slice(0, 360);
      while (bytes(excerpt) > 950) excerpt = excerpt.slice(0, -32);
      if (bytes(recent) + bytes(excerpt) > 1680) break;
      recent.unshift([from, excerpt]);
    }
    const marks = selected ? (drawing.steps[center]?.marks ?? []) : [];
    const board = selected
      ? marks.filter((m) => author(m) === "vox").map((m) => m.part)
      : undefined;
    const user_ink = penBounds(marks).slice((board?.length ?? 0) - 32);
    let left = 6400 - bytes(recent) - bytes(board ?? []) - bytes(user_ink);
    for (const i of rows) {
      const s = drawing.steps[i];
      const row = {
        id: s.id,
        label: s.label,
        math: s.math,
        note: s.note,
        ...(i === center && s.scene ? { scene: s.scene } : {}),
        line: i + 1,
        ...(s.question ? { question: true } : {}),
      };
      // Keep the selected row addressable even for unusually large Unicode diagrams.
      if (row.scene && bytes(row) + 1 > left) delete row.scene;
      if (i === center && bytes(row) + 1 > left) row.note = undefined;
      if (i === center && bytes(row) + 1 > left) row.math = undefined;
      left -= bytes(row) + 1;
      if (left < 0 || steps.length === 32) break;
      steps.push(row);
    }
    steps.sort((a, b) => a.line - b.line);
    const keys = new Set(steps.map((s) => s.id));
    const links = [];
    for (const link of drawing.links) {
      if (!keys.has(link.from) || !keys.has(link.to)) continue;
      left -= bytes(link) + 1;
      if (left < 0) break;
      links.push(link);
    }
    const slide = drawing.steps[center];
    return {
      ...(board ? { board } : {}),
      ...(user_ink.length ? { user_ink } : {}),
      ...(recent.length ? { recent } : {}),
      scene_v1: true,
      motion_v1: true,
      rig_v1: true,
      ...(this.state.presentation && slide
        ? {
            playback: {
              fps: drawing.fps ?? 12,
              line: center + 1,
              ms: slide.ms,
              text_ms: slide.text_ms,
            },
          }
        : {}),
      token,
      revision,
      total: drawing.steps.length,
      selected,
      title: drawing.title,
      steps,
      links,
    };
  };
  pen = (op: import("./board.ts").InkEdit) =>
    this.apply([op], this.state.selected, "pen");
  apply = (
    ops: Edit[],
    selected = this.state.selected,
    source: "pen" | "vox" = "vox",
  ) => {
    const { drawing, revision } = this.state;
    if (ops.length === 1 && ops[0].kind === "focus")
      return this.focus(ops[0].line - 1);
    // Submitted questions and the exact text of answers are immutable.
    const preserves = (next: Drawing) => {
      if (!this.state.answers.size) return true;
      const byId = new Map(next.steps.map((s) => [s.id, s]));
      for (const step of drawing.steps) {
        if (!this.state.answers.has(step.id)) continue;
        const after = byId.get(step.id);
        if (
          !after?.question ||
          after.label !== step.label ||
          after.note !== step.note ||
          after.math !== step.math ||
          after.scene !== step.scene ||
          after.sketch !== step.sketch
        ) {
          this.notice(
            "Submitted questions are locked. Ask Vox for a new question.",
          );
          return false;
        }
      }
      return true;
    };
    const inkOnly = ops.length > 0 && ops.every(isInk);
    let next: Drawing;
    if (
      ops.length === 1 &&
      (ops[0].kind === "undo" || ops[0].kind === "redo")
    ) {
      const back = ops[0].kind === "undo";
      const history = back ? this.past : this.future;
      const previous = history.at(-1);
      if (!previous || !preserves(previous)) return false;
      history.pop();
      (back ? this.future : this.past).push(drawing);
      next = previous;
    } else {
      try {
        next = inkOnly
          ? annotate(drawing, selected, ops, source)
          : ops.reduce(
              (d, op) =>
                change(
                  d,
                  op.kind === "move" || op.kind === "clear"
                    ? op
                    : action.parse(op),
                ),
              drawing,
            );
      } catch {
        if (
          drawing.steps.length +
            ops.reduce(
              (n, o) =>
                n + (o.kind === "sheet" ? o.count : o.kind === "add" ? 1 : 0),
              0,
            ) >
          MAX_ROWS
        ) {
          this.notice(
            "A sheet holds 2,048 entries. Start a new sheet or request fewer lines.",
          );
          return false;
        }
        this.notice(
          inkOnly
            ? "Couldn’t update this annotation. Select a drawing and keep up to 128 pen strokes and 32 annotations per step."
            : "Couldn’t apply this edit. Check the steps, connections and notation.",
        );
        return false;
      }
      if (next === drawing || !preserves(next)) return false;
      this.past = [...this.past.slice(-49), drawing];
      this.future = [];
    }
    if (!next.steps.length) this.remember({ scroll: null, slide: null });
    let timing = ops
      .slice()
      .reverse()
      .find((op): op is Playback => op.kind === "playback");
    const engine = ops.some(
      (op) => op.kind === "sheet" && op.topic === "engine",
    );
    const diagram = ops.find(
      (op) =>
        (op.kind === "add" || op.kind === "edit") &&
        (op.scene || op.sketch?.length),
    );
    if (diagram && (diagram.kind === "add" || diagram.kind === "edit")) {
      selected = diagram.id;
      if (timing && !timing.line) {
        const index = next.steps.findIndex((s) => s.id === selected);
        if (index >= 0) timing = { ...timing, line: index + 1 };
      }
    }
    const presentation = !next.steps.length
      ? null
      : (timing ??
        (engine
          ? { kind: "playback" as const, line: drawing.steps.length + 1 }
          : this.state.presentation));
    if (timing?.line) selected = next.steps[timing.line - 1]?.id ?? selected;
    this.update(
      {
        presentation,
        scrollTo:
          diagram && selected
            ? { index: next.steps.findIndex((s) => s.id === selected) }
            : next.steps.length > drawing.steps.length
              ? { index: drawing.steps.length }
              : null,
        drawing: next,
        revision: revision + 1,
        // Local ink is independent of the current spoken turn. A new
        // scene or Vox operation still rotates the stale-response guard.
        token:
          inkOnly && source === "pen" ? this.state.token : crypto.randomUUID(),
        notice: "",
        selected: next.steps.some((s) => s.id === selected) ? selected : null,
      },
      inkOnly,
    );
    return true;
  };
  // Select and acknowledge a spoken step in one update. Never acknowledge a stale
  // token, failed equation or an operation that could replace existing work.
  // Once the final narration ends, give scrubbing back to the learner at
  // the exact end of the current scene without issuing another voice turn.
  finishScene(id: string) {
    const { drawing, selected, presentation } = this.state;
    if (
      id !== selected ||
      presentation ||
      drawing.steps.some((s) => s.question)
    )
      return;
    const i = drawing.steps.findIndex((step) => step.id === id);
    if (!drawing.steps[i]?.scene) return;
    const segment = arrange(drawing.steps)[i];
    const command: Playback = { kind: "playback", line: i + 1 };
    const offset = segment.end - (i === drawing.steps.length - 1 ? 0 : 1);
    this.view.slide = { command, offset };
    this.update({ presentation: command });
  }
  receiveLesson(
    data: unknown,
    reply: string,
    resuming = false,
  ): "accepted" | "stale" | "invalid" {
    const parsed = responseSchema.safeParse(data);
    if (!parsed.success || parsed.data.operations.length > 1) return "invalid";
    if (parsed.data.token !== this.state.token) return "stale";
    const [step] = parsed.data.operations;
    if (
      step &&
      (step.kind !== "add" ||
        step.note !== reply ||
        !this.apply([step], step.id))
    )
      return "invalid";
    if (step && this.state.presentation) {
      this.remember({ slide: null });
      this.update({ presentation: null });
    }
    if (!step && !resuming) this.record("vox", reply);
    this.notice("");
    return "accepted";
  }
  receive = (data: unknown, reply: string) => {
    const parsed = responseSchema.safeParse(data);
    if (!parsed.success || typeof reply !== "string") {
      this.notice(
        "Blueprint edits are unavailable. Check your Vox version or try again.",
      );
      return false;
    }
    if (parsed.data.token !== this.state.token) return false;
    const { operations } = parsed.data;
    // A visual reply owns a new viewport target even on an existing scroll
    // drawing. Reusing the old command would restore its saved offset.
    // Spoken lessons use receiveLesson and keep their own playback clock.
    if (
      !operations.some((op) => op.kind === "playback") &&
      operations.some(
        (op) =>
          (op.kind === "add" || op.kind === "edit") &&
          (op.scene || op.sketch?.length),
      )
    )
      operations.push({ kind: "playback" });
    if (
      operations.length &&
      !this.apply(
        operations,
        operations.length === 1 && operations[0].kind === "add"
          ? operations[0].id
          : this.state.selected,
      )
    )
      return false;
    this.record("vox", reply);
    this.notice("");
    return true;
  };
  async ask(
    message: string,
    request: (
      message: string,
      context: ReturnType<Blueprint["context"]>,
    ) => Promise<{ reply: string; blueprint?: unknown }>,
  ) {
    if (this.state.busy) return;
    const requestId = ++this.requestId;
    const context = this.context();
    this.record("user", message);
    this.update({ busy: true, notice: "" });
    try {
      const answer = await request(message, context);
      if (this.requestId !== requestId) return;
      if (this.state.token === context.token)
        this.receive(answer.blueprint, answer.reply);
      else if (this.state.busy)
        this.notice(
          "The drawing changed while Vox was working. Ask again with the current selection.",
        );
    } catch {
      if (this.state.token === context.token)
        this.notice("Couldn’t reach Vox. Your draft is unchanged.");
    } finally {
      if (requestId === this.requestId) this.update({ busy: false });
    }
  }
}

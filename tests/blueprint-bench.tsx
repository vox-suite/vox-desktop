import { createRoot } from "react-dom/client";
import BlueprintPage from "@/components/blueprint/blueprint-page";
import { BlueprintContext } from "@/features/blueprint/session";
import { Blueprint } from "@/features/blueprint/document";
import "@/index.css";

const store = new Blueprint();
createRoot(document.getElementById("fixture")!).render(
  <BlueprintContext.Provider value={{ document: store, expand: () => {} }}>
    <BlueprintPage activeCall={false} />
  </BlueprintContext.Provider>,
);
const frame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(resolve));
async function painted(predicate: () => boolean) {
  const end = performance.now() + 4000;
  do {
    await frame();
    if (predicate()) {
      await frame();
      if (predicate()) return;
    }
  } while (performance.now() < end);
  throw Error("Target line did not appear");
}
const line = (i: number) =>
  document.querySelector<HTMLElement>('.bp-line[data-index="' + i + '"]');
function visible(i: number) {
  const row = line(i);
  if (!row) return false;
  const rect = row.getBoundingClientRect(),
    port = row.closest('[role="region"]')!.getBoundingClientRect();
  return rect.top < port.bottom - 30 && rect.bottom > port.top + 30;
}
async function trial(topic: "engine" | "integrals", count: number) {
  store.apply([{ kind: "clear" }]);
  await painted(() => !!document.querySelector(".bp-empty"));
  const token = store.context().token;
  const t = performance.now();
  if (
    !store.receive({ token, operations: [{ kind: "sheet", topic, count }] }, "")
  )
    throw Error("Rejected");
  const create = performance.now() - t;
  // The engine opens in Scroll view. Exercise the long-sheet renderer for both topics.
  if (store.snapshot().presentation) store.present(false);
  await painted(
    () =>
      visible(0) &&
      !!line(0)?.querySelector(topic === "engine" ? ".bp-engine" : ".katex"),
  );
  const show = performance.now() - t;
  const jumps = [];
  let mounted = 0;
  for (const i of [
    count - 1,
    0,
    Math.floor(count * 0.75),
    Math.floor(count * 0.25),
    Math.floor(count * 0.5),
  ]) {
    const start = performance.now();
    store.focus(i);
    await painted(
      () => visible(i) && line(i)?.getAttribute("aria-current") === "true",
    );
    jumps.push(performance.now() - start);
    mounted = Math.max(mounted, document.querySelectorAll(".bp-line").length);
  }
  const middle = Math.floor(count * 0.5);
  const { id, math, note, label } = store.snapshot().drawing.steps[middle];
  const ctx = store.context();
  const bytes = new TextEncoder().encode(
    JSON.stringify({ type: "blueprint_context", context: ctx }),
  ).length;
  if (bytes > 8192 || !ctx.steps.some((s) => s.id === id))
    throw Error("Voice context invalid");
  const before = performance.now();
  if (
    !store.receive(
      {
        token: ctx.token,
        operations: [{ kind: "edit", id, math, note, label: "Edited" }],
      },
      "",
    )
  )
    throw Error("Edit rejected");
  await painted(
    () =>
      visible(middle) &&
      line(middle)?.querySelector("h2")?.textContent === "Edited",
  );
  const edit = performance.now() - before;
  store.apply([{ kind: "undo" }]);
  await painted(
    () =>
      visible(middle) &&
      line(middle)?.querySelector("h2")?.textContent === label,
  );
  const region = document.querySelector<HTMLElement>(
    '[aria-label="Engineering sheet"]',
  )!;
  const frames: number[] = [];
  let prev = await frame(),
    blank = 0;
  for (let j = 0; j < 24; j++) {
    region.scrollTop += 150;
    const now = await frame();
    frames.push(now - prev);
    prev = now;
    if (
      ![...region.querySelectorAll<HTMLElement>(".bp-line")].some((el) =>
        visible(Number(el.dataset.index)),
      )
    )
      blank++;
  }
  return {
    topic,
    count,
    create,
    show,
    edit,
    jumps,
    mounted,
    bytes,
    frames,
    blank,
  };
}
Object.assign(window, { trial });

// The live exercise only accepts original math rows. The example generators
// are deliberately inaccessible from this interface.
async function writeSolution(
  problem: number,
  rows: { label: string; math: string; note: string }[],
) {
  if (!rows.length || rows.some((row) => !row.math))
    throw Error("Empty solution");
  const start = performance.now();
  const first = store.snapshot().drawing.steps.length;
  if (
    !store.receive(
      {
        token: store.context().token,
        operations: rows.map((row, i) => ({
          kind: "add",
          id: "p" + problem + "s" + i,
          label: row.label,
          math: row.math,
          note: row.note,
        })),
      },
      "",
    )
  )
    throw Error("Rejected generated solution");
  await painted(() => visible(first) && !!line(first)?.querySelector(".katex"));
  const firstVisible = performance.now() - start;
  store.focus(first + rows.length - 1);
  await painted(
    () =>
      visible(first + rows.length - 1) &&
      !!line(first + rows.length - 1)?.querySelector(".katex"),
  );
  return {
    firstVisible,
    lastVisible: performance.now() - start,
    count: store.snapshot().drawing.steps.length,
  };
}
Object.assign(window, { writeSolution });

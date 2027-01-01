import { useLayoutEffect, useRef } from "react";
import { typeset } from "@/features/blueprint/document";

export type Timing = {
  words?: [number, number][] | null;
  cues?: [string, number, number][] | null;
};
export type Ink = Timing & {
  type: "ink";
  id: string;
  elapsed: number;
  duration?: number | null;
  held?: boolean;
  done?: boolean;
  interrupted?: boolean;
};
// Pen paths in a 12 x 18 writing cell. KaTeX lays out the complete expression,
// including limits, radicals and nested fractions. Only the active glyph uses
// a pen path, then settles into the original printed form.
const paths: Record<string, string> = {
  "∫": "M11 2 C5 -1 8 20 1 16",
  x: "M1 7 Q6 4 8 14 Q9 16 11 14 M11 6 L1 15",
  y: "M2 6 Q1 18 9 10 M10 6 Q8 20 2 17",
  u: "M2 6 Q-1 20 9 11 M10 6 L9 14 L11 14",
  v: "M1 6 L5 15 Q11 8 10 6",
  e: "M2 10 Q13 10 9 6 Q4 3 2 10 Q1 18 11 13",
  d: "M10 8 C3 1 -2 17 6 14 L9 11 M11 1 L9 15",
  s: "M10 7 Q3 3 2 8 L9 12 Q10 17 1 14",
  i: "M6 6 L5 15 M6 2 l0 .6",
  n: "M2 6 L2 15 M2 9 Q10 1 10 10 L10 15",
  l: "M6 2 L5 14 L8 15",
  c: "M10 7 C1 0 -2 20 10 13",
  o: "M6 6 C-1 6 0 15 6 15 C13 15 12 6 6 6",
  C: "M11 5 C-1 -5 -2 24 11 13",
  a: "M10 9 C8 -1 -3 15 4 15 L10 10 M10 6 L10 15",
  t: "M6 2 Q3 18 10 14 M1 7 H11",
  r: "M2 6 V15 M2 9 Q7 4 11 6",
  "0": "M6 2 C0 2 0 15 6 15 C12 15 12 2 6 2",
  "1": "M2 6 L7 2 V15 M2 15 H11",
  "2": "M1 6 C3 -3 16 3 8 9 L2 15 H11",
  "3": "M2 3 Q14 0 6 8 C14 8 10 18 2 14",
  "4": "M8 2 L1 11 H11 M8 3 V15",
  "5": "M10 2 H3 L2 8 C13 4 13 19 2 14",
  "6": "M10 2 Q1 3 2 12 C4 21 18 9 6 8 L2 10",
  "7": "M1 2 H11 L4 15",
  "8": "M6 8 C-5 1 16 0 6 8 C-8 17 20 18 6 8",
  "9": "M10 7 C6 16 -4 3 6 2 Q15 2 4 15",
  "+": "M1 9 H11 M6 4 V14",
  "−": "M1 9 H11",
  "=": "M1 7 H11 M1 11 H11",
  "(": "M10 1 Q0 9 10 17",
  ")": "M2 1 Q12 9 2 17",
  π: "M1 6 H11 M4 6 L2 15 M8 6 Q7 16 11 14",
};
// KaTeX places the denominator before the numerator in the HTML layer.
// Traverse the boxes in spoken order without moving the layout or MathML.
function collect(parent: Element, marks: (HTMLElement | SVGElement)[]) {
  const children = Array.from(parent.children);
  if (parent.matches(".mfrac > .vlist-t > .vlist-r > .vlist"))
    children.reverse();
  if (
    parent.matches(".sqrt > .vlist-t > .vlist-r > .vlist") &&
    children.at(-1)?.querySelector("svg")
  )
    children.reverse();
  for (const child of children) {
    if (
      child.matches(".bp-symbol,.frac-line,.overline-line,.underline-line,svg")
    )
      marks.push(child as HTMLElement | SVGElement);
    else collect(child, marks);
  }
}
function timeline(
  marks: (HTMLElement | SVGElement)[],
  { words, cues }: Timing,
) {
  if (!words || !cues?.length) return;
  const glyphs = marks
    .map((el) =>
      el.matches(".frac-line") ? "―" : el.matches("svg") ? "√" : el.textContent,
    )
    .join("")
    .replaceAll("|", "∣")
    .replaceAll("⟹", "⇒");
  // Commas and semicolons are silent punctuation in the spoken token, but KaTeX draws
  // them separately. Reveal them at the end of the preceding spoken term.
  const symbols = Array.from(glyphs);
  let n = 0;
  const times: { start: number; end: number; n: number; len: number }[] = [];
  for (const [letters, from, to] of cues) {
    const start = words[from]?.[0],
      end = words[to - 1]?.[1];
    if (start == null || end == null || start > end) return;
    const len = Array.from(letters).length;
    if (symbols.slice(n, n + len).join("") !== letters) return;
    times.push({ start, end, n, len });
    n += len;
    if (
      (symbols[n] === "," || symbols[n] === ";") &&
      !letters.endsWith(symbols[n])
    )
      n++;
  }
  if (n !== symbols.length) return;
  return (elapsed: number) => {
    for (const { start, end, n, len } of times) {
      if (elapsed < start) return n;
      if (elapsed < end) return n + (len * (elapsed - start)) / (end - start);
    }
    return n;
  };
}
function pen(root: HTMLDivElement, timing: Timing) {
  const formula = root.querySelector<HTMLElement>(".katex-html");
  if (!formula) return;
  // Keep the MathML accessibility tree intact. Split only visible text runs.
  const walker = document.createTreeWalker(formula, NodeFilter.SHOW_TEXT);
  const text: Text[] = [];
  while (walker.nextNode())
    if (
      walker.currentNode.textContent?.replace(/[\s\u200b]/g, "") &&
      !walker.currentNode.parentElement?.closest("svg")
    )
      text.push(walker.currentNode as Text);
  for (const node of text) {
    node.replaceWith(
      ...Array.from(node.data, (ch) => {
        const span = document.createElement("span");
        span.className = "bp-symbol";
        span.textContent = ch;
        return span;
      }),
    );
  }
  const marks: (HTMLElement | SVGElement)[] = [];
  collect(formula, marks);
  const track = timeline(marks, timing);
  root.dataset.sync = track ? "words" : "duration";
  if (!marks.length || marks.length > 500) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 12 18");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.classList.add("bp-pen");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("pathLength", "1");
  svg.append(path);
  let last = -1;
  return (fraction: number, elapsed: number) => {
    const units = Math.min(
      marks.length,
      Math.max(0, track ? track(elapsed) : fraction * marks.length),
    );
    const index = Math.floor(units);
    if (index !== last) {
      svg.remove();
      for (const [i, el] of marks.entries())
        el.style.visibility = i < index ? "visible" : "hidden";
      const active = marks[index];
      if (active) {
        const shape = paths[active.textContent ?? ""];
        if (shape && active.classList.contains("bp-symbol")) {
          path.setAttribute("d", shape);
          active.append(svg);
        } else if (!track || units > index) active.style.visibility = "visible";
      }
      last = index;
      root.dataset.symbols = String(marks.length);
      root.dataset.written = String(index);
    }
    if (track && marks[index] && !marks[index].contains(svg))
      marks[index].style.visibility = units > index ? "visible" : "hidden";
    path.setAttribute("stroke-dashoffset", String(1 - (units - index)));
  };
}

export function InkEquation({ math, ink }: { math: string; ink: Ink }) {
  const ref = useRef<HTMLDivElement>(null);
  const draw = useRef<ReturnType<typeof pen>>(undefined);
  const { words, cues } = ink;
  useLayoutEffect(() => {
    const el = ref.current!;
    el.innerHTML = typeset(math);
    draw.current = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? undefined
      : pen(el, { words, cues });
  }, [math, ink.id, words, cues]);
  useLayoutEffect(() => {
    const render = draw.current;
    if (!render) return;
    const t = performance.now();
    let frame = 0;
    function update() {
      const ahead = Math.min(95, performance.now() - t);
      const elapsed = ink.elapsed + (ink.held ? 0 : ahead);
      const duration = ink.duration || 9000;
      render?.(
        ink.done ? 1 : Math.min(1, (elapsed + 55) / (duration * 0.89)),
        elapsed,
      );
      if (!ink.held && !ink.done && ahead < 95)
        frame = requestAnimationFrame(update);
    }
    update();
    return () => cancelAnimationFrame(frame);
  }, [ink, math]);
  return <div className="bp-expression" ref={ref} />;
}

export function SpokenNote({ note, ink }: { note: string; ink?: Ink }) {
  const tokens = note.split(/\s+/);
  if (
    !ink?.words ||
    ink.words.length !== tokens.length ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return <p>{note}</p>;
  const words = ink.words;
  return (
    <p aria-label={note}>
      {tokens.map((token, i) => {
        const [start, end] = words[i];
        return (
          <span
            aria-hidden="true"
            key={i}
            aria-current={ink.elapsed >= start && ink.elapsed < end}
            style={{ visibility: ink.elapsed >= start ? "visible" : "hidden" }}
          >
            {token}{" "}
          </span>
        );
      })}
    </p>
  );
}

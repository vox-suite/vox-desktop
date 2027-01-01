// Expand a bounded instruction locally. Only the requested rows are typeset or illustrated.
import type { Step } from "./document.ts";
export const MAX_ROWS = 2048;
export const strokes = ["Intake", "Compression", "Power", "Exhaust"];
const explanations = [
  "The intake valve opens. The descending piston draws a fresh air–fuel charge into the cylinder.",
  "Both valves close. The piston rises and compresses the mixture before ignition.",
  "Combustion raises cylinder pressure. The expanding gas drives the piston down and turns the crankshaft.",
  "The exhaust valve opens. The rising piston pushes the burned gases out of the cylinder.",
];
const parts = [
  ["Inlet valve", "The cam opens the inlet passage against spring pressure."],
  [
    "Piston rings",
    "The rings seal the moving piston against the cylinder wall.",
  ],
  [
    "Crankshaft",
    "The rotating crank pulls the piston toward bottom dead center.",
  ],
  [
    "Cylinder head",
    "The closed valves seal the top of the combustion chamber.",
  ],
  [
    "Connecting rod",
    "The rod transmits force between the crankpin and the piston pin.",
  ],
  ["Spark plug", "The spark initiates combustion near the end of compression."],
  [
    "Piston crown",
    "Gas pressure on the crown converts heat into mechanical work.",
  ],
  ["Crankpin", "The offset pin provides leverage about the crankshaft axis."],
  [
    "Flywheel",
    "Rotational inertia helps carry the engine through the other strokes.",
  ],
  ["Exhaust valve", "The exhaust passage opens to discharge hot gas."],
  [
    "Piston pin",
    "The pin lets the rod pivot as the piston travels along the cylinder axis.",
  ],
  [
    "Valve timing",
    "This drawing uses ideal timing. Real valves can overlap near the end of exhaust.",
  ],
];
function engine(i: number, count: number) {
  const angle = ((i + 0.5) * 720) / count;
  const phase = Math.floor(angle / 180);
  const [part, detail] = parts[Math.floor(angle / 60)];
  return {
    label: strokes[phase] + " · " + part,
    angle,
    note: explanations[phase] + " " + detail,
  };
}
function integral(i: number) {
  const n = Math.floor(i / 6) + 2;
  const k = n + 1;
  switch (i % 6) {
    case 0:
      return {
        label: "Power rule",
        math: "\\int x^{" + n + "}\\,dx=\\frac{x^{" + k + "}}{" + k + "}+C",
        note: "Increase the exponent by one, then divide by the new exponent.",
      };
    case 1:
      return {
        label: "Substitution",
        math: "\\int 2x(x^2+" + n + ")^3\\,dx=\\frac{(x^2+" + n + ")^4}{4}+C",
        note:
          "Set u = x² + " +
          n +
          ". Then du = 2x dx, leaving the integral of u³.",
      };
    case 2:
      return {
        label: "Logarithmic form",
        math: "\\int\\frac{dx}{x+" + n + "}=\\ln|x+" + n + "|+C",
        note:
          "Use u = x + " +
          n +
          ". The formula holds on either side of x = −" +
          n +
          ".",
      };
    case 3:
      return {
        label: "Integration by parts",
        math:
          "\\int x e^{" +
          n +
          "x}\\,dx=\\frac{e^{" +
          n +
          "x}(" +
          n +
          "x-1)}{" +
          n * n +
          "}+C",
        note: "Differentiate x and integrate the exponential. Subtract the integral of the remaining exponential term.",
      };
    case 4:
      return {
        label: "Cosine with a linear argument",
        math:
          "\\int\\cos(" + n + "x)\\,dx=\\frac{\\sin(" + n + "x)}{" + n + "}+C",
        note:
          "Use u = " +
          n +
          "x. The factor 1/" +
          n +
          " compensates for the inner derivative.",
      };
    default:
      return {
        label: "Definite integral",
        math:
          "\\int_0^1 x^{" +
          n +
          "}\\,dx=\\left[\\frac{x^{" +
          k +
          "}}{" +
          k +
          "}\\right]_0^1=\\frac{1}{" +
          k +
          "}",
        note: "Evaluate the antiderivative at the upper limit and subtract its value at zero.",
      };
  }
}
export function sheetRows(
  topic: "integrals" | "engine",
  count: number,
  start: number,
): Step[] {
  return Array.from({ length: count }, (_, i) => ({
    id: crypto.randomUUID(),
    x: ((start + i) % 3) * 292,
    y: Math.floor((start + i) / 3) * 178,
    ...(topic === "engine" ? engine(i, count) : integral(start + i)),
  }));
}

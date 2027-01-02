import { z } from "zod";

const moduleSpec = z.tuple([
  z.enum([
    "duct",
    "rotor",
    "stack",
    "spray",
    "burner",
    "piston",
    "spring",
    "wave",
    "valve",
    "coil",
  ]),
  z
    .string()
    .min(1)
    .max(20)
    .refine((v) => v === v.trim()),
  z.number().int().min(28).max(116),
  z.enum(["air", "liquid", "fuel", "heat", "current", "vapor", "none"]),
]);
const header = [
  z.literal("rig"),
  z.number().int().nonnegative(),
  z.array(moduleSpec).min(1).max(8),
] as const;
const placement = z
  .tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().min(120).max(600),
  ])
  .refine(([x, y, w]) => x + w <= 600 && Math.abs(y - 160) * 4 + w <= 640);
export const assembly = z
  .union([z.tuple(header), z.tuple([...header, placement])])
  .refine((row) => row[1] <= row[2].length);
export type Assembly = z.infer<typeof assembly>;
type Part = z.infer<typeof moduleSpec>;

// Every outlet is the next inlet. Allocate room by part complexity and
// distribute labels into two independent lanes to keep leaders ordered.
export function assemble(parts: Part[]) {
  const weights: number[] = parts.map(([kind]) =>
    kind === "stack" || kind === "burner" || kind === "piston" ? 1.45 : 1,
  );
  const total = weights.reduce((a, b) => a + b);
  const width = Math.min(532, parts.length * 142);
  let x = (600 - width) / 2;
  const pieces = parts.map(([kind, label, d, medium], i) => {
    const w = (weights[i] / total) * width;
    const base = x;
    x += w;
    const laneCount = Math.ceil((parts.length - (i % 2)) / 2);
    return {
      kind,
      label,
      medium,
      x: base,
      w,
      index: i + 1,
      a: (parts[i - 1]?.[2] ?? d) / 2,
      b: d / 2,
      tx: ((Math.floor(i / 2) + 0.5) * 600) / laneCount,
      side: i % 2 ? 1 : -1,
    };
  });
  const drive = pieces.filter((p) => p.kind === "rotor" || p.kind === "stack");
  const shaft = drive.length
    ? ([drive[0].x, drive.at(-1)!.x + drive.at(-1)!.w] as const)
    : null;
  return { pieces, shaft };
}
export type Piece = ReturnType<typeof assemble>["pieces"][number];

// Reconstruct every pose directly from one clock. No running simulation or
// per-frame state is needed for seek, pause, reverse or reduced motion.
export function pose(t: number) {
  const phase = 2 * Math.PI * 2 * t;
  const crankX = 0.14 * Math.cos(phase),
    crankY = 0.14 * Math.sin(phase);
  const piston = 0.2 + crankX + Math.sqrt(0.46 ** 2 - crankY ** 2);
  return { phase, crankX, crankY, piston, lift: (1 - Math.cos(phase)) / 2 };
}

// During an overview, use exact spoken names as cues. A numbered focus
// always wins. Do not guess when timings, words or names are ambiguous.
export function spokenFocus(
  rig: Assembly,
  note: string,
  words?: [number, number][] | null,
) {
  if (rig[1] || !words?.length) return;
  const tokens = note.trim().split(/\s+/);
  if (tokens.length !== words.length) return;
  const clean = (s: string) =>
    s.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  const names = rig[2].map((p) => p[1].split(/\s+/).map(clean));
  const cues: { start: number; end: number; focus: number }[] = [];
  const normalized = tokens.map(clean);
  for (let i = 0; i < tokens.length; i++) {
    let length = 0,
      focus = 0;
    names.forEach((name, index) => {
      if (
        name.length < length ||
        !name.every((w, k) => w && w === normalized[i + k])
      )
        return;
      focus = name.length === length ? 0 : index + 1;
      length = name.length;
    });
    if (focus)
      cues.push({ start: words[i][0], end: words[i + length - 1][1], focus });
    if (length) i += length - 1;
  }
  return (elapsed: number) => {
    for (const cue of cues) {
      if (elapsed < cue.start) break;
      if (elapsed < cue.end) return cue.focus;
    }
    return 0;
  };
}

// In a rotating assembly the flow occupies the space *around* the shaft.
// Reserve room for the hub and blade roots even at the smallest bore. Use
// one radius per shared port, so both halves meet exactly when scrubbing.
export function section(parts: Part[]) {
  const { pieces, shaft } = assemble(parts);
  const rotating = (p: Piece) => p.kind === "rotor" || p.kind === "stack";
  if (
    !pieces.some(rotating) ||
    !pieces.every(
      (p) => rotating(p) || ["duct", "spray", "burner"].includes(p.kind),
    )
  )
    return { pieces, shaft, axial: false };
  const radius = (r: number) => 31 + r * 0.68;
  return {
    shaft,
    axial: true,
    pieces: pieces.map((p) => ({ ...p, a: radius(p.a), b: radius(p.b) })),
  };
}

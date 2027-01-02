import { z } from "zod";
import { assembly } from "./rig.ts";

// No path strings, URLs, expressions or executable content cross this boundary.
// Groups contain only primitives, so parsing costs are bounded even for bad input.
const coord = z.number().min(-1200).max(1200);
const length = z.number().positive().max(1200);
const caption = z.string().trim().min(1).max(64);
export const shape = z.union([
  z.tuple([z.enum(["line", "arrow"]), coord, coord, coord, coord]),
  z.tuple([z.literal("box"), coord, coord, length, length]),
  z.tuple([
    z.literal("polygon"),
    z
      .array(z.tuple([coord, coord]))
      .min(3)
      .max(32),
  ]),
  z.tuple([z.literal("circle"), coord, coord, length]),
  z.tuple([z.literal("curve"), coord, coord, coord, coord, coord, coord]),
  z.tuple([z.literal("text"), coord, coord, caption]),
  z.tuple([z.literal("dim"), coord, coord, coord, coord, caption]),
]);
const shapes = z.array(shape).min(1).max(16);
const name = caption.max(24);
const teeth = z.number().int().min(18).max(96);
const route = z
  .array(z.tuple([z.number().min(0).max(600), z.number().min(0).max(320)]))
  .min(2)
  .max(24)
  .refine((points) =>
    points.some(([x, y]) => x !== points[0][0] || y !== points[0][1]),
  );
const command = z.union([
  assembly,
  z.tuple([
    z.literal("flow"),
    z.enum(["air", "fuel", "heat", "liquid", "vapor", "current"]),
    route,
  ]),
  z.tuple([
    z.literal("section"),
    z.literal("cooling"),
    z.enum(["all", "compressor", "condenser", "valve", "evaporator"]),
  ]),
  z.tuple([
    z.literal("section"),
    z.literal("engine"),
    z.enum(["all", "intake", "compression", "power", "exhaust"]),
  ]),
  shape,
  z.tuple([z.literal("move"), coord, coord, shapes]),
  z.tuple([
    z.literal("spin"),
    coord,
    coord,
    z.number().min(-3600).max(3600),
    shapes,
  ]),
  z.tuple([
    z.literal("gear"),
    name,
    coord,
    coord,
    teeth,
    z.number().min(1).max(10),
    z.number().min(-10).max(10),
  ]),
  z.tuple([z.literal("mesh"), name, name, teeth, coord]),
]);
export type Shape = z.infer<typeof shape>;
export type Scene = z.infer<typeof command>[];
export type Gear = {
  name: string;
  x: number;
  y: number;
  teeth: number;
  module: number;
  turns: number;
  phase: number;
  radius: number;
};
export const sceneSchema = z
  .array(command)
  .min(1)
  .max(32)
  .refine((commands) => {
    const names = new Set<string>();
    let count = 0;
    let parts = 0;
    for (const c of commands) {
      if (c[0] === "section" && commands.length !== 1) return false;
      if (c[0] === "rig") {
        parts += c[2].length;
        if (parts > 12) return false;
        count += c[2].length;
        continue;
      }
      count +=
        c[0] === "spin" ? c[4].length : c[0] === "move" ? c[3].length : 1;
      if (c[0] !== "gear" && c[0] !== "mesh") continue;
      if (names.has(c[1]) || (c[0] === "mesh" && !names.has(c[2])))
        return false;
      names.add(c[1]);
    }
    return (
      count <= 64 && names.size <= 8 && JSON.stringify(commands).length <= 2400
    );
  }, "Invalid scene or gear reference");

const rad = Math.PI / 180;
export function solveGears(scene: Scene): Gear[] {
  const gears = new Map<string, Gear>();
  for (const c of scene) {
    if (c[0] === "gear") {
      const [, name, x, y, teeth, module, turns] = c;
      gears.set(name, {
        name,
        x,
        y,
        teeth,
        module,
        turns,
        phase: 0,
        radius: (teeth * module) / 2,
      });
    } else if (c[0] === "mesh") {
      const [, name, source, teeth, bearing] = c;
      const driver = gears.get(source)!;
      const radius = (driver.module * teeth) / 2;
      const distance = driver.radius + radius;
      // Equal tangential speed at contact, with a tooth facing a gap.
      const pitch = ((bearing - driver.phase) * driver.teeth) / 360;
      const phase =
        bearing + 180 + ((pitch - Math.floor(pitch) - 0.5) * 360) / teeth;
      gears.set(name, {
        name,
        teeth,
        module: driver.module,
        radius,
        x: driver.x + distance * Math.cos(bearing * rad),
        y: driver.y + distance * Math.sin(bearing * rad),
        phase,
        turns: (-driver.turns * driver.teeth) / teeth,
      });
    }
  }
  return [...gears.values()];
}
export function rotation(gear: Gear, progress: number) {
  return gear.phase + 360 * gear.turns * progress;
}

// Sample the involute of the base circle on each side of every tooth.
// Model a standard 20 degree pressure angle and full-depth dedendum.
export function gearPath({ teeth, module, radius }: Gear) {
  const base = radius * Math.cos(20 * rad),
    tip = radius + module,
    root = radius - 1.25 * module;
  const start = Math.max(root, base);
  function involute(r: number) {
    const a = Math.acos(Math.min(1, base / r));
    return Math.tan(a) - a;
  }
  const half = Math.PI / (2 * teeth) + involute(radius);
  const points: string[] = [];
  const point = (r: number, a: number) =>
    points.push(
      (r * Math.cos(a)).toFixed(3) + "," + (r * Math.sin(a)).toFixed(3),
    );
  for (let i = 0; i < teeth; i++) {
    const center = (i * 2 * Math.PI) / teeth;
    for (const side of [-1, 1]) {
      const flank = (r: number) => center + side * (half - involute(r));
      if (side === -1) point(root, flank(start));
      for (let j = 0; j <= 5; j++) {
        const r = start + ((tip - start) * (side === -1 ? j : 5 - j)) / 5;
        point(r, flank(r));
      }
      if (side === 1) point(root, flank(start));
    }
  }
  return "M" + points.join("L") + "Z";
}

// Frame static diagrams from their primitives. Motion needs a stable full
// plane for the whole cycle. The pen and the renderer share this viewBox.
function staticFrame(scene: Scene) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const labels = new Map<number, number>();
  const point = (x: number, y: number) => {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  };
  for (const [i, row] of scene.entries()) {
    switch (row[0]) {
      case "rig":
      case "section":
      case "flow":
      case "move":
      case "spin":
      case "gear":
      case "mesh":
        return;
      case "polygon":
        for (const [x, y] of row[1]) point(x, y);
        break;
      case "circle":
        point(row[1] - row[3], row[2] - row[3]);
        point(row[1] + row[3], row[2] + row[3]);
        break;
      case "box":
        point(row[1], row[2]);
        point(row[1] + row[3], row[2] + row[4]);
        break;
      case "text": {
        let x = row[1];
        const y = row[2],
          half = row[3].length * 6 + 6;
        // Keep a label clear of a nearby box edge without moving it
        // from one side of the wall to the other.
        for (const box of scene) {
          if (box[0] !== "box" || y < box[2] || y > box[2] + box[4]) continue;
          const a = box[1],
            b = a + box[3];
          if (x < a) x = Math.min(a - half, x);
          else if (x > b) x = Math.max(x, b + half);
          else
            x =
              half * 2 > box[3]
                ? (a + b) / 2
                : Math.max(a + half, Math.min(x, b - half));
        }
        labels.set(i, x);
        point(x - half, y - 20);
        point(x + half, y + 6);
        break;
      }
      case "curve":
        point(row[5], row[6]);
        point(row[1], row[2]);
        point(row[3], row[4]);
        break;
      case "dim": {
        const x = (row[1] + row[3]) / 2,
          y = (row[2] + row[4]) / 2;
        point(x - row[5].length * 6, y - 28);
        point(x + row[5].length * 6, y + 4);
        point(row[1], row[2]);
        point(row[3], row[4]);
        break;
      }
      default:
        point(row[1], row[2]);
        point(row[3], row[4]);
    }
  }
  if (!Number.isFinite(left)) return;
  const width = Math.max(340, right - left + 36),
    height = Math.max(120, bottom - top + 36);
  return {
    labels,
    viewBox: [
      (left + right - width) / 2,
      (top + bottom - height) / 2,
      width,
      height,
    ].join(" "),
  };
}

export function layout(scene: Scene) {
  const frame = staticFrame(scene);
  const gears = solveGears(scene);
  // Expand the drawing plane for oversized or chained parts. Never scale
  // connected pieces separately, which would change the pitch contact.
  const left = Math.min(0, ...gears.map((g) => g.x - g.radius - g.module));
  const right = Math.max(600, ...gears.map((g) => g.x + g.radius + g.module));
  const top = Math.min(0, ...gears.map((g) => g.y - g.radius - g.module));
  const bottom = Math.max(320, ...gears.map((g) => g.y + g.radius + g.module));
  const scale = Math.max((right - left) / 600, (bottom - top) / 420);
  const pad = 18 * scale;
  // Reserve space outside the mechanism for nameplates. If the model
  // placed a caption on top of a gear, move only that caption to the margin.
  const collisions = new Map<number, number>();
  scene.forEach((row, i) => {
    if (row[0] !== "text") return;
    const [, x, y, text] = row;
    if (
      gears.some(
        (g) =>
          Math.hypot(
            Math.max(0, Math.abs(x - g.x) - text.length * 4.5 * scale),
            y - g.y,
          ) <
          g.radius + g.module + pad,
      )
    )
      collisions.set(i, collisions.size);
  });
  // A three-line nameplate needs 64 scaled units. Split crowded
  // drawings across both margins before extending the vertical view.
  const split =
    gears.length > 1 && (bottom - top) / (gears.length + 1) < 64 * scale;
  const sorted = [...gears].sort((a, b) => a.x - b.x || a.y - b.y);
  const n = split ? Math.ceil(gears.length / 2) : gears.length;
  const span = Math.max(bottom - top, n * 64 * scale);
  const extra = (span - (bottom - top)) / 2;
  const side = gears.length
    ? scale * Math.max(114, ...gears.map((g) => g.name.length * 9 + 28))
    : 0;
  const annotations = [sorted.slice(0, n), sorted.slice(n)].flatMap(
    (column, sideIndex) => {
      const rightSide = sideIndex === 1;
      const x = rightSide ? right + side : left - side;
      const edge = rightSide ? right + 6 * scale : left - 6 * scale;
      return column
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((g, i) => ({
          g,
          x,
          rightSide,
          edge,
          y: top - extra + (span * (i + 0.5)) / column.length - 7 * scale,
        }));
    },
  );
  return {
    gears,
    annotations,
    collisions,
    left,
    right,
    top,
    bottom,
    scale,
    labels: frame?.labels,
    viewBox:
      scene.length === 1 && scene[0][0] === "rig" && !scene[0][3]
        ? "0 10 600 300"
        : scene[0][0] === "section"
          ? scene[0][1] === "engine"
            ? "0 0 620 360"
            : "0 0 720 420"
          : (frame?.viewBox ??
            [
              left - pad - side,
              top - extra - pad - collisions.size * pad * 1.5,
              right - left + 2 * pad + side * (split ? 2 : 1),
              span + 2 * pad + collisions.size * pad * 1.5,
            ].join(" ")),
  };
}

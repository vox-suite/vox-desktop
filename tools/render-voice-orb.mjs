// Run from the Desktop root with Node and cwebp. No renderer runs in the app.
import { execFileSync } from "node:child_process";

const size = 64;
const columns = 12;
const rows = 16;
const width = size * columns;
const height = size * rows;
const { sin, cos, sqrt, exp, PI } = Math;
const glow = (d, w) => exp(-((d / w) ** 2));

// Project two folded sheets of light through the curved face of the orb.
// Only integer harmonics of phase are used so all folds loop together.
function light(x, y, phase) {
  const r = Math.min(1, Math.hypot(x, y));
  const z = sqrt(1 - r * r);
  const angle = 0.35 + 0.24 * cos(phase) + z * z * 0.64 * sin(phase + 0.4);
  const lens = 1 + (1 - z) * 0.52;
  const u = (x * cos(angle) - y * sin(angle)) * lens;
  const v = (y * cos(angle) + x * sin(angle)) * lens;
  const fold = 3.6 * u + phase;
  const d = v - 0.34 * sin(fold + z) - 0.12 * cos(2 * phase - u * 3);
  const w = 0.21 + 0.16 * cos(fold - 2 * phase);
  const back = v + 0.43 * sin(3 * u - phase + 0.7) + 0.17 * cos(phase);
  const silk =
    0.42 * glow(d - w / 2, w) +
    0.55 * glow(d, 0.105) +
    0.65 * glow(d, 0.035) +
    0.48 * glow(d - w, 0.038);
  const reflection =
    0.48 * glow(back, 0.21) +
    0.5 * glow(back, 0.05) +
    0.34 * glow(back + 0.17, 0.035);
  const rim = 0.49 + 0.28 * sin(5 * x - 2 * y + phase);
  const shine = glow(x + 0.34, 0.42) * glow(y + 0.69, 0.16);
  return (
    0.09 +
    0.12 * z +
    0.12 * sin(u * 4 - phase) +
    (silk * (0.8 + 0.22 * sin(fold - phase * 2)) +
      reflection * (1 - 0.5 * glow(d, 0.23))) *
      z ** 0.55 +
    rim * glow(r - 0.9, 0.11) +
    0.58 * glow(r - 0.97, 0.029) +
    0.72 * shine
  );
}

const field = new Float32Array(width * height);
for (let j = 0; j < height; j++) {
  for (let i = 0; i < width; i++) {
    const frame = Math.floor(j / size) * columns + Math.floor(i / size);
    const x = (((i % size) + 0.5) * 2) / size - 1;
    const y = (((j % size) + 0.5) * 2) / size - 1;
    field[j * width + i] = light(x, y, (2 * PI * frame) / (columns * rows));
  }
}

const ramps = {
  blue: ["060933", "2023a5", "2559ff", "19baff", "84faff", "ffffff"],
  red: ["300222", "8e0649", "f51744", "ff6552", "ffb698", "fffafa"],
  orange: ["35091a", "a32a0c", "ff6306", "ffac18", "ffe589", "fffff9"],
};
for (const [accent, ramp] of Object.entries(ramps)) {
  const colors = ramp.map((hex) => Buffer.from(hex, "hex"));
  const pixels = Buffer.alloc(field.length * 3);
  for (const [i, value] of field.entries()) {
    const p = Math.min(colors.length - 1, Math.max(0, value * 3.6));
    const a = colors[Math.floor(p)];
    const b = colors[Math.ceil(p)];
    for (let c = 0; c < 3; c++) {
      pixels[i * 3 + c] = Math.round(a[c] + (b[c] - a[c]) * (p % 1));
    }
  }
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`);
  execFileSync(
    "cwebp",
    [
      "-quiet",
      "-q",
      "91",
      "-m",
      "6",
      "-o",
      `src/assets/voice-${accent}.webp`,
      "--",
      "-",
    ],
    { input: Buffer.concat([header, pixels]) },
  );
}

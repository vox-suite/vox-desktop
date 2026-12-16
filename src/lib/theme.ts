import { useSyncExternalStore } from "react";
import { VOX_COLORS, type VoxBrand, type VoxColor } from "@/styles/vox-tokens";

export type { VoxColor };
export type ThemePref = "auto" | "light" | "dark";
export const accents = ["blue", "red", "orange"] as const;
export type Accent = (typeof accents)[number];
export type Theme = "light" | "dark";
export type VoxColors = Record<VoxColor, string>;

const STORAGE_KEY = "vox-theme";
const root = () => document.documentElement;

export function getThemePref(): ThemePref {
  const pref = root().dataset.themePref;
  return pref === "light" || pref === "dark" ? pref : "auto";
}

export function setThemePref(pref: ThemePref) {
  const system = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  root().dataset.themePref = pref;
  root().dataset.theme = pref === "auto" ? system : pref;
  savePreference(STORAGE_KEY, pref);
}

function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The window keeps its theme even if storage is unavailable.
  }
}

function getAccent(): Accent {
  const value = root().dataset.accent;
  return value === "red" || value === "orange" ? value : "blue";
}

export function setAccent(value: Accent) {
  root().dataset.accent = value;
  savePreference("vox-accent", value);
}

export function useAccent(): Accent {
  return useSyncExternalStore(subscribe, getAccent);
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(root(), { attributes: true, attributeFilter: ["data-theme", "data-theme-pref", "data-accent"] });
  return () => observer.disconnect();
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => (root().dataset.theme === "light" ? "light" : "dark"));
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, getThemePref);
}

export const token = (name: VoxColor) => `var(--vox-${name})`;

export const brandToken = (name: VoxBrand) => `var(--vox-brand-${name})`;

export const fade = (color: string, percent: number) =>
  `color-mix(in srgb, ${color} ${percent}%, transparent)`;

export const alpha = (name: VoxColor, percent: number) =>
  fade(token(name), percent);

/** Resolved token value, for canvas, WebGL, map styles and SVG attributes that cannot read CSS variables. */
export function readToken(name: VoxColor | "action"): string {
  return getComputedStyle(root()).getPropertyValue(`--vox-${name}`).trim();
}

export function readColors(): VoxColors {
  const style = getComputedStyle(root());
  return Object.fromEntries(
    VOX_COLORS.map((name) => [name, style.getPropertyValue(`--vox-${name}`).trim()]),
  ) as VoxColors;
}

const colorCache = new Map<string, VoxColors>();

function colorsSnapshot(): VoxColors {
  const theme = `${root().dataset.theme ?? "dark"}:${getAccent()}`;
  let colors = colorCache.get(theme);
  if (!colors) {
    colors = readColors();
    colorCache.set(theme, colors);
  }
  return colors;
}

export function useVoxColors(): VoxColors {
  return useSyncExternalStore(subscribe, colorsSnapshot);
}

export function withAlpha(hex: string, opacity: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6);
  const n = Number.parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`;
}

export type TintStyle = { bg: string; border: string; dot: string; text: string; subtext: string };

export function tintStyle(color: string): TintStyle {
  return {
    bg: `color-mix(in srgb, ${color} 22%, var(--vox-surface-raised))`,
    border: `color-mix(in srgb, ${color} 35%, transparent)`,
    dot: color,
    text: token("text"),
    subtext: `color-mix(in srgb, ${color} 65%, var(--vox-text))`,
  };
}

/** Mask color at a given opacity; masks and compositing read alpha only, so the hue is irrelevant. */
export const maskAlpha = (opacity: number) => `rgb(0 0 0 / ${opacity})`;

export function fadeMask(solidUntil: number, endOpacity = 0) {
  const image = `linear-gradient(to bottom, ${maskAlpha(1)} 0%, ${maskAlpha(1)} ${solidUntil}%, ${maskAlpha(endOpacity)} 100%)`;
  return { maskImage: image, WebkitMaskImage: image };
}

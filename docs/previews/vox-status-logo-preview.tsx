import { createRoot } from "react-dom/client";
import { useState } from "react";
import { VoxStatusLogo } from "../../src/components/vox-status-logo";
import type { VoxOrbVisualState } from "../../src/components/vox-logo";
import "../../src/index.css";

const variants: [VoxOrbVisualState, string, string][] = [
  ["idle", "Idle", "The original orb drifts gently."],
  ["connecting", "Connecting", "The dotted columns curl around the sphere."],
  [
    "active",
    "Active call",
    "A traveling wave ripples through the particle field.",
  ],
  [
    "error",
    "Error",
    "The same columns draw inward, then relax in a soft pulse.",
  ],
];

export function ConnectionDemo() {
  const [state, setState] = useState<VoxOrbVisualState>("idle");

  return (
    <section
      className="mt-6 flex flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-white/5 px-5 py-3"
      aria-label="Preview the morph"
    >
      <VoxStatusLogo animateIdle state={state} size={48} />
      <div className="flex flex-wrap gap-2">
        {variants.map(([value, label]) => (
          <button
            key={value}
            className="rounded-md border border-white/10 px-3 py-2 text-xs hover:bg-white/5 aria-pressed:bg-white/10"
            aria-pressed={state === value}
            onClick={() => setState(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <main className="h-screen overflow-auto bg-[#0d0e11] p-10 text-[#dedee5]">
    <h1 className="text-2xl font-medium">Motion inside the Vox logo</h1>
    <ConnectionDemo />
    <p className="mt-3 text-sm text-[#9898a4]">
      The same particle silhouette anchors each state.
    </p>
    <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
      {variants.map(([variant, name, description]) => (
        <section
          key={variant}
          className="flex flex-col items-center rounded-2xl border border-[#2c2c35] bg-[#14151a] p-7 text-center"
        >
          <VoxStatusLogo animateIdle state={variant} size={180} />
          <h2 className="mt-6 text-base font-medium">{name}</h2>
          <p className="mt-3 min-h-16 text-xs leading-relaxed text-[#9898a4]">
            {description}
          </p>
          <div className="mt-5 flex items-center gap-3">
            <VoxStatusLogo animateIdle state={variant} size={24} />
            <span className="text-xs">{name}</span>
          </div>
        </section>
      ))}
    </div>
    <p className="mt-6 text-xs text-[#9898a4]">
      The orb morphs continuously between states. Reduced motion holds each
      shape still.
    </p>
  </main>,
);

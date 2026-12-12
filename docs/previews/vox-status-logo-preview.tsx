import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { VoxLogo } from "../../src/components/vox-logo";
import { VoxStatusLogo } from "../../src/components/vox-status-logo";
import "../../src/index.css";

export function ConnectionDemo() {
  const [state, setState] = useState<"idle" | "connecting" | "active">("idle");

  useEffect(() => {
    if (state !== "connecting") return;
    const timer = setTimeout(() => setState("active"), 4000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <button
      className="inline-flex items-center gap-3 rounded-xl border border-current/20 px-4 py-2"
      onClick={() => setState(state === "idle" ? "connecting" : "idle")}
    >
      <VoxStatusLogo animateIdle state={state} size={24} />
      <span>
        {state === "idle"
          ? "Talk to Vox"
          : state === "connecting"
            ? "Connecting…"
            : "Listening"}
      </span>
    </button>
  );
}

createRoot(document.getElementById("root")!).render(
  <main className="min-h-screen bg-[#0d0e11] p-10 text-[#dedee5]">
    <h1 className="text-2xl font-medium">Vox logo preview</h1>
    <div className="mt-8 grid max-w-3xl gap-5 sm:grid-cols-2">
      {[
        { name: "Dark", className: "bg-[#14151a] text-[#dedee5]" },
        { name: "Light", className: "bg-[#f3f4f7] text-[#15161a]" },
      ].map(({ name, className }) => (
        <section
          key={name}
          className={`flex flex-col items-center gap-6 rounded-2xl p-7 ${className}`}
        >
          <h2 className="text-base font-medium">{name}</h2>
          <VoxLogo animated size={180} />
          <ConnectionDemo />
        </section>
      ))}
    </div>
  </main>,
);

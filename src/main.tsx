import { invoke } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "@/app";
import { UpdateGate } from "@/components/update-gate";
import { ErrorBoundary } from "@/components/error-boundary";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./index.css";
import { installPlatform } from "@/platform";
import { tauriPlatform } from "@/platform/tauri-platform";

installPlatform(tauriPlatform);

// Send only categories. Exceptions may contain account or document data.
for (const [event, kind] of [
  ["error", "script"],
  ["unhandledrejection", "promise"],
  ["vox-render-error", "render"],
] as const) {
  window.addEventListener(event, () => {
    void invoke("report_ui_fault", { kind }).catch(() => {});
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <TooltipProvider>
        <App showWorkspaceFeatures />
        <UpdateGate />
      </TooltipProvider>
    </ErrorBoundary>
  </StrictMode>,
);

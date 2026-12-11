import type { DesktopPage } from "@/features/desktop-control/types";

export type ShellTab = DesktopPage | "settings";

export const connectionsTitle = "Connections";

export function isShellTabAvailable(
  tab: ShellTab,
  showWorkspaceFeatures: boolean,
) {
  return (
    showWorkspaceFeatures ||
    tab === "settings" ||
    tab === "agent" ||
    tab === "connections" ||
    tab === "timeline"
  );
}

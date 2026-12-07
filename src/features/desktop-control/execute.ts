import { invoke } from "@tauri-apps/api/core";
import { desktopStore } from "./store.ts";
import type { AppCommand, DesktopPage } from "./types.ts";
import { resolveTimelineFilter } from "../timeline/filters.ts";
import { desktopActions } from "./action-state.ts";
const pages = new Set([
  "agent",
  "timeline",
  "meetings",
  "usage",
  "connections",
  "updates",
]);
const text = (value: unknown, label: string) => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`Specify ${label}`);
  return value;
};
export async function executeDesktopCommand(
  command: AppCommand,
): Promise<unknown> {
  const args = command.arguments ?? {};
  desktopActions.start(command.commandId, command.action);
  try {
    let output: unknown;
    switch (command.action) {
      case "navigate": {
        const page = text(args.page, "a page");
        if (!pages.has(page)) throw new Error("Unsupported page");
        desktopStore.navigate(page as DesktopPage);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        output = { page };
        break;
      }
      case "terminal_panel":
        if (typeof args.open !== "boolean")
          throw new Error("Specify whether to open the terminal");
        if (args.open && "__TAURI_INTERNALS__" in window)
          await invoke("terminal_open");
        desktopStore.patch({ terminalOpen: args.open });
        output = { open: args.open };
        break;
      case "timeline_filter": {
        const filter = resolveTimelineFilter(args);
        desktopStore.patch({
          page: "timeline",
          timeline: filter,
        });
        // A remote command may change the view without returning the user's event rows.
        output = { page: "timeline", filterApplied: true };
        break;
      }
      default:
        throw new Error("Unsupported action");
    }
    desktopActions.finish(command.commandId, "completed");
    return output;
  } catch (error) {
    desktopActions.finish(
      command.commandId,
      "failed",
      error instanceof Error ? error.message : String(error),
    );
    throw error;
  }
}

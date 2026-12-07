export type DesktopPage =
  "agent" | "timeline" | "meetings" | "usage" | "connections" | "updates";
export type TimelineFilter = {
  startAt: string;
  endAt: string;
  timezone: string;
  spendingOnly: boolean;
  merchant: string | null;
  category: string | null;
};
export type DesktopContext = {
  revision: number;
  page: DesktopPage;
  timezone: string;
  timeline: TimelineFilter | null;
  terminalOpen: boolean;
};
export type AppCommand = {
  commandId: string;
  expiresAt: string;
  expectedRevision: number | null;
  action: string;
  arguments: Record<string, unknown>;
};
export type AppResult = {
  commandId: string;
  ok: boolean;
  context: DesktopContext;
  output?: unknown;
  error?: string;
};

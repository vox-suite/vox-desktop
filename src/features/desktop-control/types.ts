export type DesktopPage =
  "agent" | "blueprint" | "tasks" | "timeline" | "meetings" | "connections";
export type TimelineFilter = {
  source?: string;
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

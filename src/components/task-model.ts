import {
  CalendarClock,
  Circle,
  CircleCheck,
  Archive,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

export type Status =
  "suggested" | "confirmed" | "done" | "expired" | "dismissed";
export type Task = {
  id: string;
  title: string;
  state: Status;
  due: string;
  estimated: boolean;
  origin:
    | "chat"
    | "voice"
    | "day_event"
    | "agent"
    | "manual"
    | "meeting"
    | "meeting_unassigned";
  meeting_id: string | null;
};

export const groups = {
  suggested: {
    action: { label: "Confirm", next: "confirmed" },
    empty: "Meeting follow-ups and Vox suggestions will appear here.",
    label: "Suggested",
    icon: Sparkles,
    tone: "text-info",
  },
  confirmed: {
    action: { label: "Mark done", next: "done" },
    empty: "Confirm a suggestion or add a task to get started.",
    label: "Confirmed",
    icon: Circle,
    tone: "text-foreground",
  },
  done: {
    action: { label: "Reopen", next: "confirmed" },
    empty: "Completed tasks will appear here.",
    label: "Done",
    icon: CircleCheck,
    tone: "text-success",
  },
  expired: {
    action: null,
    empty: "No expired suggestions.",
    label: "Expired",
    icon: CalendarClock,
    tone: "text-muted-foreground",
  },
  dismissed: {
    action: null,
    empty: "No dismissed suggestions.",
    label: "Dismissed",
    icon: Archive,
    tone: "text-muted-foreground",
  },
} satisfies Record<
  Status,
  {
    label: string;
    empty: string;
    icon: LucideIcon;
    tone: string;
    action: { label: string; next: Status } | null;
  }
>;

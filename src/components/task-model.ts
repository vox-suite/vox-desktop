import {
  Blocks,
  Mic,
  MessageCircle,
  NotebookPen,
  Sun,
  UserRound,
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
  remaining_minutes?: number | null;
  effort_sources?: string[] | null;
  subtasks?: { id: string; title: string; done: boolean; manual: boolean }[];
  description?: string | null;
  created_at?: string;
  state: Status;
  due: string;
  estimated: boolean;
  origin:
    | "devrev"
    | "chat"
    | "voice"
    | "day_event"
    | "agent"
    | "manual"
    | "meeting"
    | "meeting_unassigned";
  meeting_id: string | null;
};

export function taskIssue(task: Task) {
  return task.origin === "devrev" && !task.meeting_id
    ? task.title.match(/^(ISS-\d+)\s*·\s*(.+)$/)
    : null;
}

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
    label: "To do",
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

export const origins = {
  voice: [Mic, "Voice chat"],
  chat: [MessageCircle, "Vox chat"],
  day_event: [Sun, "Day review"],
  agent: [Sparkles, "From Vox"],
  devrev: [Blocks, "DevRev"],
  manual: [UserRound, "Personal"],
  meeting: [NotebookPen, "Meeting"],
  meeting_unassigned: [NotebookPen, "Meeting"],
} as const;

export function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return [hours && hours + "h", minutes % 60 && (minutes % 60) + "m"]
    .filter(Boolean)
    .join(" ");
}

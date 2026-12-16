import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  Clock3,
  Loader2,
  Link2,
  PenLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CanvasPanel } from "@/components/ui/canvas-panel";
import { IconTile } from "@/components/ui/icon-tile";
import { Textarea } from "@/components/ui/textarea";
import { Effort } from "./task-workload";
import { TaskChecklist, type ChecklistChange } from "./task-checklist";
import { groups, type Task } from "./task-model";

const fullDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function TaskDetails({
  task,
  origin,
  busy,
  onSave,
  onChecklist,
  onOpenMeeting,
  children,
  onClose,
}: {
  task: Task;
  origin: string;
  busy: boolean;
  onChecklist: (change: ChecklistChange) => Promise<boolean>;
  onSave: (text: string) => Promise<boolean>;
  onOpenMeeting: (id: string) => void;
  children: ReactNode;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  const editing = typeof draft === "string";
  const group = groups[task.state];
  const suggestion = task.state === "suggested";
  const meeting = task.meeting_id;
  return (
    <CanvasPanel
      id="task-details"
      title={task.title}
      description={group.label}
      icon={
        <IconTile>
          <group.icon className={group.tone} />
        </IconTile>
      }
      onClose={onClose}
      focusOnOpen
      footer={!editing && children}
    >
      <div className="grid gap-5">
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-4 text-sm">
          {task.created_at && (
            <>
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Clock3 className="size-4" />
                Created
              </dt>
              <dd>
                <time dateTime={task.created_at}>
                  {fullDate.format(new Date(task.created_at))}
                </time>
              </dd>
            </>
          )}
          <dt className="flex items-center gap-2 text-muted-foreground">
            <CalendarClock className="size-4" />
            {suggestion
              ? "Expires"
              : task.state === "expired"
                ? "Expired"
                : "Due"}
          </dt>
          <dd>
            <time dateTime={task.due}>
              {fullDate.format(new Date(task.due))}
            </time>
            {task.estimated && (
              <span className="block text-xs text-muted-foreground">
                Estimated deadline
              </span>
            )}
          </dd>
          <dt className="flex items-center gap-2 text-muted-foreground">
            <Link2 className="size-4" />
            Source
          </dt>
          <dd>
            {meeting ? (
              <Button
                variant="link"
                className="h-auto p-0"
                onClick={() => onOpenMeeting(meeting)}
              >
                Open meeting <ArrowUpRight />
              </Button>
            ) : (
              origin
            )}
          </dd>
          {(task.state === "confirmed" || suggestion) && (
            <>
              <dt className="text-muted-foreground">Time left</dt>
              <dd>
                <Effort
                  task={task}
                  busy={busy || editing}
                  onChange={(remaining_minutes) =>
                    void onChecklist({ remaining_minutes })
                  }
                />
                {task.effort_sources?.length ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Vox used{" "}
                    {task.effort_sources
                      .map((s) => (s === "DevRev" ? s : s.toLowerCase()))
                      .join(" · ")}
                  </p>
                ) : task.remaining_minutes ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Your estimate
                  </p>
                ) : null}
              </dd>
            </>
          )}
        </dl>
        {suggestion && (
          <p className="text-sm text-reading">
            {task.origin === "meeting_unassigned" &&
              "The meeting didn’t establish who owns this. "}
            Confirm this suggestion before the deadline to keep it on your list.
          </p>
        )}
        <section className="grid gap-3 border-t pt-5">
          <div className="flex items-center justify-between">
            <h3 className="vox-section-title">Description</h3>
            {!editing && (
              <Button
                size="sm"
                variant="ghost"
                autoFocus={draft === null}
                disabled={busy}
                onClick={() => setDraft(task.description ?? "")}
              >
                <PenLine />
                {task.description ? "Edit" : "Add description"}
              </Button>
            )}
          </div>
          {editing ? (
            <form
              className="grid gap-3"
              onSubmit={async (event) => {
                event.preventDefault();
                setFailed(false);
                if (await onSave(draft.trim())) setDraft(null);
                else setFailed(true);
              }}
            >
              <Textarea
                aria-label="Description"
                autoFocus
                maxLength={4000}
                className="min-h-36 max-h-80"
                value={draft}
                disabled={busy}
                onChange={(event) => setDraft(event.target.value)}
              />
              {failed && (
                <p role="alert" className="text-destructive">
                  Couldn’t save the description. Try again.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                    setFailed(false);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={busy || draft.trim() === (task.description ?? "")}
                >
                  {busy && <Loader2 className="motion-safe:animate-spin" />}Save
                  description
                </Button>
              </div>
            </form>
          ) : (
            <p className="leading-6 whitespace-pre-wrap wrap-anywhere select-text text-reading">
              {task.description || "No description yet."}
            </p>
          )}
        </section>
        <TaskChecklist
          task={task}
          busy={busy || editing}
          onChange={onChecklist}
        />
      </div>
    </CanvasPanel>
  );
}

import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  Clock3,
  Loader2,
  ListChecks,
  Timer,
  PenLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CanvasPanel } from "@/components/ui/canvas-panel";
import { IconTile } from "@/components/ui/icon-tile";
import { Textarea } from "@/components/ui/textarea";
import { Effort } from "./task-workload";
import { TaskChecklist, type ChecklistChange } from "./task-checklist";
import { groups, taskIssue, type Task } from "./task-model";
import "./task-details.css";

const fullDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const deadlineDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
});
const deadlineTime = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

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
  const issue = taskIssue(task);
  const due = new Date(task.due);
  const showEffort = suggestion || task.state === "confirmed";
  const deadlineLabel = suggestion
    ? "Expires"
    : task.state === "expired"
      ? "Expired"
      : task.estimated
        ? "Estimated deadline"
        : "Due";
  return (
    <CanvasPanel
      id="task-details"
      title={issue?.[2] ?? task.title}
      description={[group.label, origin, issue?.[1]]
        .filter(Boolean)
        .join(" · ")}
      alignHeaderIcon="start"
      icon={
        <IconTile className="task-status-symbol">
          {task.state === "confirmed" ? (
            <ListChecks />
          ) : (
            <group.icon className={group.tone} />
          )}
        </IconTile>
      }
      onClose={onClose}
      focusOnOpen
      footer={!editing && children}
    >
      <div className="task-inspector-body">
        <div>
          <dl className="task-schedule">
            <div>
              <dt>
                <CalendarClock aria-hidden />
                {deadlineLabel}
              </dt>
              <dd>
                <time dateTime={task.due} title={fullDate.format(due)}>
                  <strong>{deadlineDate.format(due)}</strong>
                  {deadlineTime.format(due)}
                </time>
                {task.estimated && (suggestion || task.state === "expired") && (
                  <small>Estimated deadline</small>
                )}
              </dd>
            </div>
            {showEffort && (
              <div>
                <dt>
                  <Timer aria-hidden />
                  Time left
                </dt>
                <dd>
                  <Effort
                    task={task}
                    busy={busy || editing}
                    onChange={(remaining_minutes) =>
                      void onChecklist({ remaining_minutes })
                    }
                  />
                  {task.effort_sources?.length ? (
                    <small>Vox estimate</small>
                  ) : task.remaining_minutes ? (
                    <small>Your estimate</small>
                  ) : null}
                </dd>
              </div>
            )}
          </dl>
          <div className="task-provenance">
            {task.created_at && (
              <span>
                <Clock3 aria-hidden />
                <span>Created</span>
                <time dateTime={task.created_at}>
                  {fullDate.format(new Date(task.created_at))}
                </time>
              </span>
            )}
            {meeting && (
              <Button
                variant="link"
                className="h-auto p-0 text-xs"
                onClick={() => onOpenMeeting(meeting)}
              >
                Open meeting <ArrowUpRight />
              </Button>
            )}
          </div>
          {showEffort && !!task.effort_sources?.length && (
            <p className="task-estimate-sources">
              Vox used{" "}
              {task.effort_sources
                .map((source) =>
                  source === "DevRev" ? source : source.toLowerCase(),
                )
                .join(" · ")}
            </p>
          )}
        </div>
        {suggestion && (
          <p className="text-sm text-reading">
            {task.origin === "meeting_unassigned" &&
              "The meeting didn’t establish who owns this. "}
            Confirm this suggestion before the deadline to keep it on your list.
          </p>
        )}
        <section className="grid min-w-0 gap-2">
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
            <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere select-text text-reading">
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

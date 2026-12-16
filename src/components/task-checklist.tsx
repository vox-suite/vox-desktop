import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Task } from "./task-model";

export type ChecklistChange =
  | { remaining_minutes: number | null }
  | { add_subtask: string }
  | { subtask: { id: string; done: boolean } };

export function TaskChecklist({
  task,
  busy,
  onChange,
}: {
  task: Task;
  busy: boolean;
  onChange: (change: ChecklistChange) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<{ id: string; done: boolean }>();
  const [failed, setFailed] = useState(false);
  const steps = task.subtasks ?? [];
  const checked = (step: (typeof steps)[number]) =>
    pending?.id === step.id ? pending.done : step.done;
  const editable = task.state === "suggested" || task.state === "confirmed";
  if (!editable && !steps.length) return null;
  async function save(change: ChecklistChange) {
    setFailed(false);
    if ("subtask" in change) setPending(change.subtask);
    try {
      if (!(await onChange(change))) setFailed(true);
      else if ("add_subtask" in change) setDraft("");
    } finally {
      setPending(undefined);
    }
  }
  return (
    <section className="grid gap-3 border-t pt-5" aria-label="Subtasks">
      <div className="flex items-center justify-between">
        <h3 className="vox-section-title">Subtasks</h3>
        {steps.length > 0 && (
          <span
            className="text-xs tabular-nums text-muted-foreground"
            aria-live="polite"
          >
            {steps.filter(checked).length} of {steps.length} done
          </span>
        )}
      </div>
      {steps.map((step) => (
        <label key={step.id} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-primary"
            disabled={busy || !editable}
            checked={checked(step)}
            onChange={(e) =>
              void save({ subtask: { id: step.id, done: e.target.checked } })
            }
          />
          <span
            className={
              checked(step)
                ? "break-words min-w-0 text-muted-foreground line-through"
                : "break-words min-w-0"
            }
          >
            {step.title}
          </span>
        </label>
      ))}
      {editable && steps.length < 24 && (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && draft.trim()) void save({ add_subtask: draft.trim() });
          }}
        >
          <Input
            aria-label="New subtask"
            placeholder="Add a step"
            maxLength={180}
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button
            type="submit"
            variant="ghost"
            aria-label="Add subtask"
            disabled={busy || !draft.trim()}
          >
            <Plus />
          </Button>
        </form>
      )}
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          Couldn’t save this step. Check for duplicates and try again.
        </p>
      )}
    </section>
  );
}

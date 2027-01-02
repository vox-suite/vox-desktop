import { Check, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { requestPlan, useDrawing } from "@/features/blueprint/session";
import type { Step } from "@/features/blueprint/document";

export function AnswerLine({ step }: { step: Step }) {
  const { document: store, answers, checking } = useDrawing();
  const saved = answers.get(step.id);
  const verdict = saved?.review;
  if (!saved)
    return (
      <form
        className="bp-answer"
        onSubmit={(event) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem(
            "answer",
          ) as HTMLTextAreaElement;
          if (input.value.trim())
            void store.submit(step.id, input.value, requestPlan);
        }}
      >
        <label>
          Your answer
          <Textarea
            name="answer"
            maxLength={1000}
            required
            placeholder="Write your answer here…"
            defaultValue={store.drafts.get(step.id)}
            onChange={(e) => store.drafts.set(step.id, e.target.value)}
          />
        </label>
        <Button size="sm" type="submit">
          Submit answer
        </Button>
      </form>
    );
  return (
    <section
      className="bp-answer"
      aria-label="Submitted answer"
      aria-live="polite"
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LockKeyhole size={13} /> Your answer
      </div>
      <div className="whitespace-pre-wrap select-text">
        {verdict?.correct === false ? <s>{saved.answer}</s> : saved.answer}
      </div>
      {verdict ? (
        <>
          {verdict.correct ? (
            <strong className="flex items-center gap-1 text-success">
              <Check size={16} />
              Correct
            </strong>
          ) : (
            <strong className="text-action">
              Correction · {verdict.correction}
            </strong>
          )}
          <div>{verdict.explanation}</div>
        </>
      ) : checking.has(step.id) ? (
        "Vox is checking your answer…"
      ) : (
        <>
          <div>Vox couldn’t check this answer yet.</div>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void store.submit(step.id, saved.answer, requestPlan)
            }
          >
            Retry check
          </Button>
        </>
      )}
    </section>
  );
}

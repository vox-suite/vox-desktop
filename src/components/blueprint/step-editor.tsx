import { SketchPad } from "./sketch-pad";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { type Step, typeset } from "@/features/blueprint/document";
import { useDrawing } from "@/features/blueprint/session";

const symbols = [
  "π",
  "θ",
  "Δ",
  "α",
  "β",
  "Σ",
  "∞",
  "≈",
  "≤",
  "≥",
  "±",
  "√",
  "×",
  "÷",
  "→",
  "⇌",
  "°",
  "Ω",
  "µ",
  "²",
  "₹",
  "€",
  "🚀",
  "💡",
  "🎯",
  "⚡",
  "✅",
  "⭐",
];
export function StepEditor({
  step,
  close,
}: {
  step?: Step;
  close: () => void;
}) {
  const { document: store, revision } = useDrawing();
  const [base] = useState(revision);
  const [label, setLabel] = useState(step?.label ?? "");
  const [note, setNote] = useState(step?.note ?? "");
  const [ink, setInk] = useState(step?.sketch ?? []);
  const [math, setMath] = useState(step?.math ?? "");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  let preview = "";
  let invalid = false;
  if (math.trim()) {
    try {
      preview = typeset(math);
    } catch {
      invalid = true;
    }
  }
  function insert(symbol: string) {
    const el = input.current;
    if (!el) return;
    const start = el.selectionStart ?? label.length;
    const end = el.selectionEnd ?? start;
    el.focus();
    if (label.length - end + start + symbol.length > 160) return;
    setLabel(label.slice(0, start) + symbol + label.slice(end));
    requestAnimationFrame(() =>
      el.setSelectionRange(start + symbol.length, start + symbol.length),
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto">
        <DialogTitle>{step ? "Edit step" : "Add step"}</DialogTitle>
        <DialogDescription>
          Use a label on its own or add an equation.
        </DialogDescription>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid || base !== revision || !label.trim()) return;
            const id = step?.id ?? crypto.randomUUID();
            if (
              store.apply(
                [
                  {
                    kind: step ? "edit" : "add",
                    id,
                    label,
                    sketch: ink,
                    note: note.trim() || undefined,
                    math: math.trim() || undefined,
                  },
                ],
                id,
              )
            )
              close();
            else
              setError(
                "Couldn’t add this step. A drawing holds up to 2,048 lines.",
              );
          }}
        >
          <label className="grid gap-2">
            Label
            <Input
              ref={input}
              maxLength={160}
              autoFocus
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Name this step"
            />
          </label>
          <label className="grid gap-2">
            Explanation
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={520}
            />
          </label>
          <div
            role="group"
            aria-label="Insert symbol or emoji"
            className="flex flex-wrap gap-1"
          >
            {symbols.map((s) => (
              <Button
                variant="ghost"
                size="icon-sm"
                key={s}
                type="button"
                aria-label={"Insert " + s}
                onClick={() => insert(s)}
              >
                {s}
              </Button>
            ))}
          </div>
          <label className="grid gap-2">
            Equation (LaTeX)
            <Input
              maxLength={256}
              className="font-mono"
              placeholder="A = \pi r^2"
              value={math}
              onChange={(e) => setMath(e.target.value)}
            />
          </label>
          {preview && (
            <div
              className="overflow-x-auto text-center"
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          )}
          {(invalid || error || base !== revision) && (
            <p role="alert" className="text-destructive">
              {base !== revision
                ? "The drawing changed. Reopen this step to edit the latest version."
                : invalid
                  ? "Check the equation syntax."
                  : " " + error}
            </p>
          )}
          <details open={!!ink.length}>
            <summary className="mb-2 cursor-pointer">
              Sketch on the sheet
            </summary>
            <SketchPad ink={ink} change={setInk} />
          </details>
          <DialogFooter>
            <Button variant="ghost" type="button" onClick={close}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!label.trim() || invalid || base !== revision}
            >
              {step ? "Apply changes" : "Add step"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

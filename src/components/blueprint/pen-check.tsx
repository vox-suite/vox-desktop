import { useSyncExternalStore } from "react";
import {
  Eye,
  EyeOff,
  CircleCheck,
  PencilLine,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { typeset } from "@/features/blueprint/document";
import type { PenReview } from "@/features/blueprint/handwriting";

export function CheckMath({ watch }: { watch: PenReview }) {
  const enabled =
    useSyncExternalStore(watch.subscribe, watch.snapshot) !== "off";
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-pressed={enabled}
      aria-label="Share ink with Vox"
      title={
        enabled
          ? "Vox checks a crop of your ink when you pause. Click to stop sharing."
          : "Share ink with Vox for live feedback"
      }
      onClick={watch.toggle}
    >
      {enabled ? <Eye /> : <EyeOff />}
      <span className="bp-share-label">
        {enabled ? "Sharing ink" : "Private ink"}
      </span>
    </Button>
  );
}
function Equation({ latex }: { latex: string }) {
  let html;
  try {
    html = typeset(latex);
  } catch {
    html = undefined;
  }
  return html ? (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span>{latex}</span>
  );
}
export function PenFeedback({ watch }: { watch: PenReview }) {
  const state = useSyncExternalStore(watch.subscribe, watch.snapshot);
  if (state === "off") return null;
  const result = typeof state === "object" ? state : undefined;
  const status = typeof state === "string" ? state : state.status;
  const label = {
    ready: "Vox is listening",
    writing: "Watching your pen",
    checking: "Reading your work…",
    failed: "Check unavailable",
    correct: "Looks right",
    mistake: "Check this step",
    unfinished: "Keep writing",
    unclear: "Hard to read",
  }[status];
  const Icon =
    status === "correct"
      ? CircleCheck
      : status === "mistake"
        ? PencilLine
        : Sparkles;
  return (
    <div
      className="bp-pen-feedback"
      data-state={status}
      role="status"
      aria-live="polite"
    >
      <span className="flex items-center gap-2 text-xs font-medium">
        <Icon size={16} />
        {label}
      </span>
      {result?.latex && (
        <div
          className="min-w-0 overflow-x-auto"
          aria-label="Recognized handwriting"
        >
          <Equation latex={result.latex} />
        </div>
      )}
      <span className="min-w-0 text-xs text-muted-foreground">
        {result?.hint ??
          (status === "failed"
            ? "Couldn’t check this line. Try again or rewrite it."
            : "Vox checks a crop of your pen strokes when you pause.")}
      </span>
      {(status === "failed" || status === "unclear") && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Retry math check"
          onClick={watch.retry}
        >
          <RotateCcw />
        </Button>
      )}
    </div>
  );
}

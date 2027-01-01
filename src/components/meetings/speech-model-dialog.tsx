import { useSyncExternalStore } from "react";
import { Check, Loader2, Download } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { RecordingSession } from "@/features/meetings/recording";
export function SpeechModelDialog({ session }: { session: RecordingSession }) {
  const { model, modelReady, busy, setupOpen, error } = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
  );
  const phase = model?.phase ?? "checking";
  const working = [
    "checking",
    "downloading",
    "verifying",
    "cancelling",
    "uninitialized",
  ].includes(phase);
  const total = model?.total_bytes ?? 249356958;
  const done = Math.min(total, model?.downloaded_bytes ?? 0);
  const label =
    phase === "downloading"
      ? "Downloading speech model"
      : phase === "verifying"
        ? "Verifying speech model"
        : phase === "cancelling"
          ? "Cancelling download"
          : phase === "checking" || phase === "uninitialized"
            ? "Checking local speech"
            : modelReady
              ? "Local speech is ready"
              : phase === "cancelled"
                ? "Download cancelled"
                : "Set up local speech";
  return (
    <Dialog
      open={setupOpen}
      onOpenChange={(open) => {
        if (!open) session.closeSetup();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Local speech recognition</DialogTitle>
          <DialogDescription>
            Transcribe meetings and distinguish speakers on this computer. Vox
            only remembers voices you explicitly save in Speech tools.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="flex items-start gap-3">
            {modelReady ? (
              <Check className="mt-0.5 size-4 text-mint" aria-hidden="true" />
            ) : working ? (
              <Loader2
                className="mt-0.5 size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Download
                className="mt-0.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <div>
              <p className="text-sm font-medium">
                {model?.engine === "custom"
                  ? "Your custom local model"
                  : "Whisper Base multilingual"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {model?.engine === "custom"
                  ? "Uses the engine and model files you selected."
                  : "148 MB download for Whisper + 101 MB for NVIDIA TitaNet"}
              </p>
            </div>
          </div>
          <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
            <p role="status" className="text-sm font-medium">
              {label}
              {modelReady && model?.voice_ready === false && !working && (
                <span className="block text-xs text-muted-foreground">
                  Speaker matching is unavailable on this device.
                </span>
              )}
            </p>
            {phase === "downloading" && (
              <>
                <progress
                  aria-label="Speech model download"
                  max={total}
                  value={done}
                  className="h-2 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-mint [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-mint"
                />
                <p className="text-xs tabular-nums text-muted-foreground">
                  {(done / 1e6).toFixed(1)} of {(total / 1e6).toFixed(1)} MB ·{" "}
                  {Math.floor((done / total) * 100)}%
                </p>
              </>
            )}
            {phase === "verifying" && (
              <p className="text-xs text-muted-foreground">
                Checking the complete file before enabling transcription.
              </p>
            )}
          </div>
          {(model?.error || error) && (
            <Alert variant="destructive">
              <AlertDescription className="wrap-anywhere">
                {model?.error || error}
              </AlertDescription>
            </Alert>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Setup downloads verified models from Hugging Face and GitHub. It
            sends no meeting audio or transcript. TitaNet Large uses the CC BY
            4.0 license.
          </p>
          <details className="border-t border-line pt-3">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Use existing local files
            </summary>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              For advanced setups, choose a trusted local speech engine and a
              compatible model already on this computer.
            </p>
            <Button
              className="mt-2"
              size="sm"
              variant="outline"
              disabled={busy || working}
              onClick={() => void session.chooseModel()}
            >
              Choose engine and model files
            </Button>
          </details>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => session.closeSetup()}>
            {working ? "Continue in background" : "Done"}
          </Button>
          {working &&
          (phase === "downloading" ||
            phase === "verifying" ||
            phase === "cancelling") ? (
            <Button
              variant="outline"
              disabled={busy || phase === "cancelling"}
              onClick={() => void session.cancelModel()}
            >
              Cancel download
            </Button>
          ) : !working &&
            (!modelReady ||
              model?.engine === "custom" ||
              model?.voice_ready === false) ? (
            <Button disabled={busy} onClick={() => void session.installModel()}>
              {phase === "failed" || phase === "cancelled"
                ? "Retry download"
                : modelReady && model?.engine === "bundled"
                  ? "Download speaker model"
                  : "Download local model"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

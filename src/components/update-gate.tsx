import { Button } from "@/components/ui/button";
import { useAppUpdate } from "@/hooks/use-app-update";

export function UpdateGate() {
  const { version, required, busy, message, action, label, openReleases } =
    useAppUpdate();
  if (!required) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="update-title"
      className="fixed inset-0 z-[100] grid place-items-center bg-background/95 p-6 backdrop-blur"
    >
      <div className="max-w-sm space-y-4 text-center">
        <h2 id="update-title" className="font-heading text-2xl">
          Update required
        </h2>
        <p className="text-sm text-muted-foreground">
          Vox {version} is no longer supported. {message}
        </p>
        <div className="flex justify-center gap-2">
          <Button disabled={busy} onClick={action}>
            {label}
          </Button>
          <Button variant="outline" onClick={openReleases}>
            Download manually
          </Button>
        </div>
      </div>
    </div>
  );
}

import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useCoreConnectorAccounts } from "./core-connector-accounts";

import type { ModuleDefinition, ModuleSetup } from "./setup-model";

export function ActivityImport({
  module,
  setup,
  service,
  running,
}: {
  module: ModuleDefinition;
  setup: ModuleSetup;
  service: ReturnType<typeof useCoreConnectorAccounts>;
  running: boolean;
}) {
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const limit = setup.max_bytes ?? 16 * 1024 * 1024;
  const operation = module.capabilities?.find(
    ({ operation }) => operation === "import",
  );
  return (
    <form
      className="grid gap-2"
      aria-label={operation?.label ?? "Import activity"}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const upload = new FormData(form).get("activity");
        if (!(upload instanceof File)) return;
        if (upload.size === 0 || upload.size > limit) {
          setError(
            `Choose a nonempty file up to ${Math.floor(limit / (1024 * 1024))} MiB.`,
          );
          return;
        }
        setError("");
        setReading(true);
        try {
          if (
            await service.importActivity(
              module.id,
              await upload.text(),
              operation?.id,
            )
          )
            form.reset();
        } catch {
          setError("Vox could not read the selected file.");
        } finally {
          setReading(false);
        }
      }}
    >
      <label className="grid gap-1.5 text-xs">
        {setup.label || "Activity file"}
        <Input
          name="activity"
          type="file"
          accept={setup.accept ?? undefined}
          required
          onChange={() => setError("")}
        />
      </label>
      {error && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
      <Button
        size="sm"
        type="submit"
        disabled={reading || running || service.busy}
      >
        {reading || running ? (
          <Loader2 aria-hidden className="motion-safe:animate-spin" />
        ) : (
          <Upload aria-hidden />
        )}
        {reading
          ? "Reading file…"
          : running
            ? "Importing activity…"
            : (operation?.label ?? "Import activity")}
      </Button>
    </form>
  );
}

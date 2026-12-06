import { useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useCoreConnectorAccounts } from "./core-connector-accounts";

const formats = {
  youtube: {
    file: "watch-history.json",
    accept: ".json",
    source: "Google Takeout",
    maxMiB: 24,
  },
  strava: {
    file: "activities.csv",
    accept: ".csv",
    source: "your English-language Strava account archive",
    maxMiB: 16,
  },
};

export function ActivityImport({
  provider,
  service,
  running,
}: {
  provider: keyof typeof formats;
  service: ReturnType<typeof useCoreConnectorAccounts>;
  running: boolean;
}) {
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const { file, accept, source, maxMiB } = formats[provider];
  return (
    <form
      className="grid gap-2"
      aria-label="Import activity"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const upload = new FormData(form).get("activity");
        if (!(upload instanceof File)) return;
        if (
          upload.size === 0 ||
          upload.size > maxMiB * 1024 * 1024 ||
          !upload.name.toLowerCase().endsWith(accept)
        ) {
          setError(`Choose a ${accept} file up to ${maxMiB} MiB.`);
          return;
        }
        setError("");
        setReading(true);
        try {
          if (await service.importActivity(provider, await upload.text()))
            form.reset();
        } catch {
          setError("Vox could not read the selected file.");
        } finally {
          setReading(false);
        }
      }}
    >
      <label className="grid gap-1.5 text-xs">
        {file}
        <Input
          name="activity"
          type="file"
          accept={accept}
          required
          onChange={() => setError("")}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        Choose {file} from {source}.
      </p>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Button
        size="sm"
        type="submit"
        disabled={reading || running || service.busy}
      >
        <Upload aria-hidden /> {reading ? "Reading file…" : "Import activity"}
      </Button>
    </form>
  );
}

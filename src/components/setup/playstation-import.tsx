import { useMemo, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import type { Row } from "read-excel-file/browser";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useCoreConnectorAccounts } from "./core-connector-accounts";
import {
  gameplaySessions,
  suggestedColumns,
  type GameplayColumns,
  type GameplayField,
} from "./playstation-gameplay";

const fields: [GameplayField, string][] = [
  ["title", "Game title"],
  ["start", "Session start"],
  ["end", "Session end"],
  ["seconds", "Duration in seconds"],
  ["platform", "Console"],
];
const maxSessions = 50_000;
const maxBytes = 24 * 1024 * 1024;

export function PlayStationImport({
  service,
  functionId,
  running,
}: {
  service: ReturnType<typeof useCoreConnectorAccounts>;
  functionId: string;
  running: boolean;
}) {
  const [sheet, setSheet] = useState<Row[]>();
  const [columns, setColumns] = useState<GameplayColumns>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const preview = useMemo(
    () =>
      sheet && columns ? gameplaySessions(sheet.slice(1), columns) : undefined,
    [sheet, columns],
  );
  const count = preview?.sessions.length ?? 0;
  const locked = reading || running || service.busy;

  async function read(file: File | undefined) {
    setSheet(undefined);
    setColumns(undefined);
    setError("");
    if (!file) return;
    if (
      !/\.xlsx$/i.test(file.name) ||
      file.size === 0 ||
      file.size > maxBytes
    ) {
      setError(
        "Choose the Sony .xlsx workbook, up to 24 MB. If Sony sent a ZIP, extract the workbook first.",
      );
      return;
    }
    setReading(true);
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const rows = await readSheet(file, "Gameplay Detail");
      const first = rows.findIndex((row) => {
        const suggested = suggestedColumns(row);
        return suggested.title >= 0 && suggested.start >= 0;
      });
      const selected = rows.slice(Math.max(first, 0));
      if (selected.length < 2) {
        setError("The Gameplay Detail worksheet has no session rows.");
        return;
      }
      setSheet(selected);
      setColumns(suggestedColumns(selected[0]));
    } catch {
      setError(
        "Vox couldn’t open the Gameplay Detail worksheet. Check that the Sony workbook includes that sheet.",
      );
    } finally {
      setReading(false);
    }
  }

  return (
    <form
      className="grid gap-3 rounded-lg border border-border p-3"
      aria-label="Import PlayStation gameplay"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!preview || !count || count > maxSessions || locked) return;
        const form = event.currentTarget;
        const contents = JSON.stringify(preview.sessions);
        if (new Blob([contents]).size > maxBytes) {
          setError(
            "Split the worksheet into smaller workbooks to import this many rows.",
          );
          return;
        }
        if (await service.importActivity("playstation", contents, functionId)) {
          form.reset();
          setSheet(undefined);
          setColumns(undefined);
        }
      }}
    >
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">Import Sony data export</h3>
        <p className="text-xs text-muted-foreground">
          Choose the workbook that contains Gameplay Detail. Vox reads it on
          this device and adds the selected gameplay data to Timeline.
        </p>
      </div>
      <label className="grid gap-1.5 text-xs">
        Sony workbook
        <Input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={locked}
          onChange={(event) => void read(event.target.files?.[0])}
        />
      </label>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {sheet && columns && preview && (
        <fieldset disabled={locked} className="grid min-w-0 gap-2">
          <legend className="mb-2 text-xs font-medium">
            Match workbook columns
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {fields.map(([field, label]) => (
              <label className="grid min-w-0 gap-1 text-xs" key={field}>
                {label}
                <select
                  className="h-8 min-w-0 rounded-md border border-input bg-background px-2 text-xs"
                  value={columns[field]}
                  onChange={(event) => {
                    const index = Number(event.target.value);
                    setColumns(
                      (previous) => previous && { ...previous, [field]: index },
                    );
                  }}
                >
                  <option value={-1}>
                    {field === "title" || field === "start"
                      ? "Select column"
                      : "None"}
                  </option>
                  {sheet[0].map((cell, index) => (
                    <option key={index} value={index}>
                      {typeof cell === "string" && cell.trim()
                        ? cell
                        : `Column ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground" role="status">
            {count > maxSessions
              ? "This workbook has more than 50,000 sessions. Split the worksheet into smaller workbooks."
              : count > 0
                ? `${count.toLocaleString()} gameplay rows ready. ${preview.skipped.toLocaleString()} skipped.`
                : "Choose a game title and a start column with a full date and time."}
          </p>
          <p className="text-xs text-muted-foreground">
            Vox reads timestamps without an offset as UTC.
          </p>
        </fieldset>
      )}
      <Button
        size="sm"
        type="submit"
        disabled={!count || count > maxSessions || locked}
      >
        {reading || running ? (
          <Loader2 aria-hidden className="motion-safe:animate-spin" />
        ) : (
          <Upload aria-hidden />
        )}
        {reading
          ? "Reading workbook…"
          : running
            ? "Importing gameplay…"
            : "Import to Timeline"}
      </Button>
    </form>
  );
}

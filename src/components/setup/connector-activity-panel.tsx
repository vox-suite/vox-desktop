import { ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StateRows, WorkspaceState } from "@/components/ui/workspace-state";
import { platform } from "@/platform";
import {
  getConnectorRuns,
  statusCode,
  type ConnectorRun,
  type SyncCounts,
} from "./core-connector-accounts";
import { connectorSyncFailure } from "./connector-sync-failure";

const stateLabels = {
  running: "Running",
  paused: "Paused",
  succeeded: "Completed",
  failed: "Failed",
  interrupted: "Interrupted",
};

const originLabels = {
  manual: "Manual sync",
  scheduled: "Scheduled sync",
  import: "File import",
};
const stageLabels = {
  scanning: "Scanning",
  resuming: "Checking saved progress for",
  paused: "Paused before",
  page_saved: "Page saved",
  unit_completed: "Completed",
};

const time = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const logTime = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

function Results({ counts }: { counts: SyncCounts }) {
  return (
    <dl className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-surface">
      {(["fetched", "changed", "skipped"] as const).map((label) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5 px-2 py-1.5">
          <dt className="order-2 text-xs capitalize text-muted-foreground">
            {label}
          </dt>
          <dd className="font-mono text-sm tabular-nums">
            {counts[label].toLocaleString()}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RunCard({
  run,
  units,
  initiallyOpen,
  latestForAccount,
}: {
  run: ConnectorRun;
  units: string;
  initiallyOpen: boolean;
  latestForAccount: boolean;
}) {
  const progress = run.steps.at(-1)?.detail;
  const counts = run.counts ?? progress?.counts;
  const running = run.state === "running";
  const failed = run.state === "failed" || run.state === "interrupted";
  const inProgress =
    running && progress && progress.stage !== "unit_completed" ? 1 : 0;
  return (
    <details
      open={initiallyOpen}
      className="group rounded-lg border border-border bg-surface-raised"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {run.account}
          </span>
          <span className="block text-xs leading-relaxed text-muted-foreground">
            {originLabels[run.origin]} ·{" "}
            <time dateTime={run.started_at}>
              {time.format(new Date(run.started_at))}
            </time>
          </span>
        </span>
        <Badge variant={failed ? "destructive" : "secondary"}>
          {running && (
            <Loader2 aria-hidden className="motion-safe:animate-spin" />
          )}
          {run.state === "paused" && latestForAccount
            ? "Waiting to resume"
            : stateLabels[run.state]}
        </Badge>
        <ChevronDown
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground group-open:rotate-180"
        />
      </summary>
      <div className="grid gap-3 border-t border-border p-3">
        {run.error_code && (
          <p
            className={
              failed
                ? "rounded-md border border-destructive/25 bg-destructive/5 p-2 text-xs leading-relaxed"
                : "rounded-md border border-border bg-surface p-2 text-xs leading-relaxed text-muted-foreground"
            }
          >
            {run.state === "paused" && !latestForAccount
              ? "Progress was saved at this step."
              : connectorSyncFailure(run.error_code)}
          </p>
        )}
        {progress ? (
          <div className="grid gap-2 text-xs">
            {progress.total > 0 && (
              <>
                <progress
                  aria-label={`Completed ${units}`}
                  value={progress.completed}
                  max={progress.total}
                  className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
                />
                <p className="text-muted-foreground">
                  {progress.completed} of {progress.total} {units} complete ·{" "}
                  {Math.max(
                    0,
                    progress.total - progress.completed - inProgress,
                  )}{" "}
                  pending
                </p>
              </>
            )}
            <p className="wrap-anywhere">
              {stageLabels[progress.stage]} {progress.unit} · Page{" "}
              {progress.page}
            </p>
          </div>
        ) : (
          running && (
            <p className="text-xs text-muted-foreground">
              Waiting for the connector to report progress.
            </p>
          )
        )}
        {counts && <Results counts={counts} />}
        <div>
          <h4 className="text-xs font-medium">Recent steps</h4>
          <ol aria-label="Run log" className="divide-y divide-border text-xs">
            <li className="py-2">
              <time
                dateTime={run.started_at}
                className="mr-2 font-mono text-muted-foreground"
              >
                {logTime.format(new Date(run.started_at))}
              </time>
              {originLabels[run.origin]} started
            </li>
            {run.steps.map(({ at, detail }, index) => (
              <li key={`${at}-${index}`} className="wrap-anywhere py-2">
                <time
                  dateTime={at}
                  className="mr-2 font-mono text-muted-foreground"
                >
                  {logTime.format(new Date(at))}
                </time>
                {stageLabels[detail.stage]} · {detail.unit} · Page {detail.page}
              </li>
            ))}
            {run.finished_at && (
              <li className="py-2">
                <time
                  dateTime={run.finished_at}
                  className="mr-2 font-mono text-muted-foreground"
                >
                  {logTime.format(new Date(run.finished_at))}
                </time>
                {stateLabels[run.state]}
              </li>
            )}
          </ol>
        </div>
      </div>
    </details>
  );
}

export function ConnectorActivityPanel({ provider }: { provider: string }) {
  const [runs, setRuns] = useState<ConnectorRun[]>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const retry = () => setRefresh((current) => current + 1);
  useEffect(() => {
    let active = true;
    let pending = false;
    let inFlight = false;
    let timer: number | undefined;

    async function load() {
      if (inFlight || !active) return;
      inFlight = true;
      pending = false;
      try {
        const results = await getConnectorRuns(provider);
        if (active) {
          setRuns(results);
          setError("");
        }
      } catch (reason) {
        if (active)
          setError(
            statusCode(reason) === "404"
              ? "Run history isn’t available on this Core server yet."
              : "Vox couldn’t load connector activity.",
          );
      } finally {
        inFlight = false;
        if (pending) schedule();
      }
    }

    function schedule() {
      if (!active) return;
      pending = true;
      if (inFlight || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void load();
      }, 350);
    }

    const unsubscribe = platform().live.subscribe((event) => {
      if (
        event.type === "connector_status" ||
        (event.type === "connector_run_progress" &&
          event.module === provider) ||
        (event.type === "canvas_stream" && event.connected === true)
      )
        schedule();
    });
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [provider, refresh]);

  // A server restart may prevent the terminal event from reaching the desktop.
  useEffect(() => {
    const now = Date.now();
    const deadlines = (runs ?? [])
      .filter((run) => run.state === "running")
      .map((run) => Date.parse(run.deadline))
      .filter((deadline) => deadline > now);
    if (!deadlines.length) return;
    const timer = window.setTimeout(
      () => setRefresh((current) => current + 1),
      Math.min(...deadlines) - now + 1000,
    );
    return () => window.clearTimeout(timer);
  }, [runs]);

  return (
    <section aria-label="Connector activity" className="grid min-w-0 gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Sync runs</h3>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Refresh activity"
          onClick={retry}
        >
          <RefreshCw />
        </Button>
      </div>
      {error && <WorkspaceState error title={error} onRetry={retry} />}
      {!runs && !error && (
        <StateRows label="Loading connector activity…" count={3} />
      )}
      {runs?.length === 0 && !error && (
        <WorkspaceState
          title="No runs yet"
          description="New syncs and imports will appear here."
        />
      )}
      {runs?.map((run, index) => (
        <RunCard
          key={run.id}
          run={run}
          units={provider === "github" ? "repositories" : "items"}
          initiallyOpen={index === 0 || run.state === "running"}
          latestForAccount={
            !runs.some(
              (other) =>
                other.account_instance_id === run.account_instance_id &&
                other.started_at > run.started_at,
            )
          }
        />
      ))}
    </section>
  );
}

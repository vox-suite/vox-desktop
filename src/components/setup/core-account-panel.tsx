import { useState } from "react";
import {
  ChevronDown,
  CircleAlert,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { WorkspaceState, StateRows } from "@/components/ui/workspace-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ActivityImport } from "./activity-import";
import { PlayStationImport } from "./playstation-import";
import { parsePlayStationCredential } from "./playstation-credential";
import { GithubRepositories } from "./github-repositories";
import { connectorSyncFailure } from "./connector-sync-failure";
import { platform } from "@/platform";
import type {
  CoreAccount,
  useCoreConnectorAccounts,
} from "./core-connector-accounts";
import type { ModuleDefinition } from "./setup-model";

const syncState: Record<CoreAccount["sync_state"], string> = {
  never: "Never synced",
  running: "Syncing",
  paused: "Waiting to resume",
  succeeded: "Synced",
  failed: "Sync failed",
};

export function CoreAccountPanel({
  module,
  service,
}: {
  module: ModuleDefinition;
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [credential, setCredential] = useState("");
  const [invalidPlayStationCredential, setInvalidPlayStationCredential] =
    useState(false);
  const {
    data,
    busy,
    loadError,
    message,
    pending,
    reload,
    startOAuth,
    cancelOAuth,
    linkCredential,
    sync,
  } = service;
  const { id: provider, label: title, setup } = module;
  const isPlayStationCredential =
    provider === "playstation" && setup?.field === "npsso";
  const syncFunction = module.capabilities?.find(
    ({ operation }) => operation === "sync",
  );
  const accounts =
    data?.accounts.filter((account) => account.provider === provider) ?? [];
  const isImport = setup?.kind === "import";
  const available = module.available && !loadError;
  const playstationImport =
    provider === "playstation"
      ? module.capabilities?.find(({ operation }) => operation === "import")
      : undefined;
  const hasAccountSetup =
    setup?.kind === "credential" || setup?.kind === "oauth";
  const helpUrl = externalHelpUrl(setup?.help_url);
  const needsLink = accounts.some(
    (account) => account.sync_error === "reconnect_required",
  );

  const setupHelp = available && (
    <>
      {(isPlayStationCredential || setup?.help) && (
        <p className="text-xs text-muted-foreground">
          {isPlayStationCredential
            ? "Sign in to PlayStation, then paste the response from the token page or its NPSSO value."
            : setup?.help}
        </p>
      )}
      {helpUrl && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void platform().browser?.openExternal(helpUrl)}
        >
          {setup?.help_url_label || "Open setup instructions"}{" "}
          <ExternalLink aria-hidden />
        </Button>
      )}
    </>
  );
  const credentialForm = available &&
    setup?.kind === "credential" &&
    setup.field && (
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = isPlayStationCredential
            ? parsePlayStationCredential(credential)
            : credential.trim();
          setInvalidPlayStationCredential(isPlayStationCredential && !value);
          if (setup.field && value)
            void linkCredential(provider, setup.field, value).then((linked) => {
              if (linked) setCredential("");
            });
        }}
      >
        <label className="grid gap-1.5 text-xs">
          {setup.label || `${title} credential`}
          <Input
            type="password"
            value={credential}
            onChange={(event) => {
              setCredential(event.target.value);
              setInvalidPlayStationCredential(false);
            }}
            aria-invalid={invalidPlayStationCredential || undefined}
            aria-describedby={
              invalidPlayStationCredential
                ? "playstation-credential-error"
                : undefined
            }
            autoComplete="off"
            maxLength={8192}
            required
          />
        </label>
        {invalidPlayStationCredential && (
          <p
            id="playstation-credential-error"
            role="alert"
            className="text-xs text-destructive"
          >
            Paste the JSON from the PlayStation token page or the 64-character
            NPSSO value.
          </p>
        )}
        <Button type="submit" disabled={busy || !credential.trim()}>
          {needsLink
            ? `Reconnect ${title}`
            : accounts.length
              ? `Link another ${title} account`
              : `Link ${title}`}
        </Button>
      </form>
    );

  return (
    <section className="grid min-w-0 gap-3" aria-label={`${title} accounts`}>
      {loadError && (
        <Alert className="bg-surface-raised p-3">
          <AlertTitle className="flex items-center gap-2 text-xs">
            <CircleAlert aria-hidden className="size-3.5 text-destructive" />
            Accounts unavailable
          </AlertTitle>
          <AlertDescription className="mt-1 text-xs leading-relaxed">
            {loadError}
          </AlertDescription>
          <Button
            className="mt-2 w-fit"
            size="sm"
            variant="secondary"
            onClick={() => void reload()}
          >
            Try again
          </Button>
        </Alert>
      )}
      {!data && !loadError && (
        <StateRows
          label="Loading accounts…"
          count={2}
          className="rounded-lg border border-border"
        />
      )}
      {data && !loadError && !available && (
        <WorkspaceState
          error
          title={`${title} setup is unavailable`}
          description="Core has not enabled this connector."
          className="rounded-lg border border-border"
        />
      )}
      {data &&
        available &&
        !accounts.length &&
        !isImport &&
        hasAccountSetup &&
        pending?.provider !== provider && (
          <WorkspaceState
            title="No linked accounts"
            description={`Link a ${title} account to sync activity.`}
            className="rounded-lg border border-border py-5"
          />
        )}
      {message && (
        <p role="status" className="rounded-md border p-2 text-sm">
          {message}
        </p>
      )}
      {accounts.map((account) => (
        <div
          key={account.instance_id}
          className="grid min-w-0 gap-3 rounded-lg border border-border bg-surface-raised p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={cn(
                "min-w-0 wrap-anywhere text-sm font-medium",
                !isImport && account.account_id !== "import" && "text-action",
              )}
            >
              {account.display_name || account.account_id}
            </p>
            <span role="status">
              <Badge
                variant={
                  account.sync_state === "failed" ? "destructive" : "secondary"
                }
              >
                {account.sync_state === "running" && (
                  <Loader2 className="motion-safe:animate-spin" />
                )}
                {account.account_id === "import" &&
                account.sync_state === "succeeded"
                  ? "Imported"
                  : syncState[account.sync_state]}
              </Badge>
            </span>
          </div>
          {account.sync_error && (
            <Alert
              className={
                account.sync_state === "paused"
                  ? undefined
                  : "border-destructive/25 bg-destructive/5"
              }
            >
              {account.sync_state !== "paused" && (
                <CircleAlert
                  className="size-3.5 text-destructive"
                  aria-hidden
                />
              )}
              <AlertDescription className="text-xs leading-relaxed">
                {connectorSyncFailure(account.sync_error)}
              </AlertDescription>
            </Alert>
          )}
          <AccountSyncDetails account={account} />
          {!isImport && account.account_id !== "import" && (
            <Button
              variant="outline"
              size="sm"
              disabled={
                !available ||
                busy ||
                module.contract?.sync_to_database === false ||
                account.sync_state === "running" ||
                account.sync_error === "reconnect_required"
              }
              onClick={() =>
                void sync(account.instance_id, provider, syncFunction?.id)
              }
            >
              <RefreshCw aria-hidden />
              {account.sync_state === "failed"
                ? "Retry sync"
                : (syncFunction?.label ?? "Sync now")}
            </Button>
          )}
          {setup?.addons?.includes("repositories") && available && (
            <GithubRepositories account={account} service={service} />
          )}
        </div>
      ))}
      {setup?.kind === "oauth" && pending?.provider === provider && (
        <div className="grid gap-2 rounded-md border p-2">
          <p role="status" className="text-sm text-muted-foreground">
            Finish linking {title} in your browser.
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void cancelOAuth()}
          >
            Cancel setup
          </Button>
        </div>
      )}
      {setup?.kind === "oauth" && !pending && available && (
        <Button disabled={busy} onClick={() => void startOAuth(provider)}>
          {needsLink
            ? `Reconnect ${title}`
            : accounts.length
              ? `Link another ${title} account`
              : `Link ${title}`}{" "}
          <ExternalLink aria-hidden />
        </Button>
      )}
      {!credentialForm && setupHelp}
      {playstationImport && available && (
        <PlayStationImport
          service={service}
          functionId={playstationImport.id}
          running={accounts.some(
            (account) =>
              account.account_id === "import" &&
              account.sync_state === "running",
          )}
        />
      )}
      {isImport && available && (
        <ActivityImport
          module={module}
          setup={setup}
          service={service}
          running={accounts.some((account) => account.sync_state === "running")}
        />
      )}
      {credentialForm &&
        (provider === "github" && accounts.length > 0 && !needsLink ? (
          <details className="group rounded-lg border border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
              Link another GitHub account
              <ChevronDown
                aria-hidden
                className="size-4 text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <div className="grid gap-3 border-t border-border p-3">
              {setupHelp}
              {credentialForm}
            </div>
          </details>
        ) : (
          <div className="grid gap-3">
            {setupHelp}
            {credentialForm}
          </div>
        ))}
    </section>
  );
}

const syncTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function AccountSyncDetails({ account }: { account: CoreAccount }) {
  const {
    last_synced_at: lastSuccess,
    last_attempt_at: lastAttempt,
    sync_counts: counts,
  } = account;
  if (!lastSuccess && !lastAttempt) return null;

  return (
    <div className="space-y-2">
      <dl className="grid gap-1.5 text-xs">
        {lastAttempt && account.sync_state !== "succeeded" && (
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
            <dt className="text-muted-foreground">Latest attempt</dt>
            <dd>
              <time dateTime={lastAttempt}>
                {syncTime.format(new Date(lastAttempt))}
              </time>
            </dd>
          </div>
        )}
        {lastSuccess && (
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
            <dt className="text-muted-foreground">Last successful sync</dt>
            <dd>
              <time dateTime={lastSuccess}>
                {syncTime.format(new Date(lastSuccess))}
              </time>
            </dd>
          </div>
        )}
      </dl>
      {lastSuccess && counts && (
        <dl
          aria-label="Last successful sync results"
          className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-surface"
        >
          {(
            [
              ["Fetched", counts.fetched],
              ["Changed", counts.changed],
              ["Skipped", counts.skipped],
            ] as const
          ).map(([label, count]) => (
            <div
              key={label}
              className="flex min-w-0 flex-col gap-0.5 px-2 py-1.5"
            >
              <dt className="order-2 text-xs text-muted-foreground">{label}</dt>
              <dd className="font-mono text-sm tabular-nums">
                {count.toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function externalHelpUrl(value?: string | null) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    return undefined;
  }
}

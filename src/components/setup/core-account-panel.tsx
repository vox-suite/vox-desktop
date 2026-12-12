import { useState } from "react";
import { CircleAlert, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActivityImport } from "./activity-import";
import { GithubRepositories } from "./github-repositories";
import { platform } from "@/platform";
import type {
  CoreAccount,
  useCoreConnectorAccounts,
} from "./core-connector-accounts";
import type { ModuleDefinition } from "./setup-model";

const syncState: Record<CoreAccount["sync_state"], string> = {
  never: "Never synced",
  running: "Syncing",
  succeeded: "Synced",
  failed: "Sync failed",
};

const failures: Record<string, string> = {
  reconnect_required: "Reconnect this account to restore access.",
  history_gap: "Spotify’s available history did not reach the previous sync. Some older plays may be missing.",
  rate_limited: "The provider is rate limiting requests. Try again later.",
  provider_unavailable: "This provider is unavailable on Core.",
  interrupted: "The sync was interrupted. Run it again.",
  sync_failed: "The sync failed. Try again.",
  invalid_input: "Check the file format or connector setup and try again.",
};

export function CoreAccountPanel({
  module,
  service,
}: {
  module: ModuleDefinition;
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [credential, setCredential] = useState("");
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
  const syncFunction = module.capabilities?.find(
    ({ operation }) => operation === "sync",
  );
  const accounts =
    data?.accounts.filter((account) => account.provider === provider) ?? [];
  const isImport = setup?.kind === "import";
  const available = module.available && !loadError;
  const helpUrl = externalHelpUrl(setup?.help_url);
  const needsLink = accounts.some(
    (account) => account.sync_error === "reconnect_required",
  );

  return (
    <section className="grid min-w-0 gap-3" aria-label={`${title} accounts`}>
      <h3 className="text-sm font-semibold">Accounts</h3>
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
        <p role="status" className="text-sm text-muted-foreground">
          Loading accounts…
        </p>
      )}
      {data && !loadError && !available && (
        <p className="text-sm text-muted-foreground">
          {title} setup is unavailable on the Vox server.
        </p>
      )}
      {message && (
        <p role="status" className="rounded-md border p-2 text-sm">
          {message}
        </p>
      )}
      {accounts.map((account) => (
        <div
          key={account.instance_id}
          className="setup-account-record grid min-w-0 gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-all text-sm font-medium">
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
                {syncState[account.sync_state]}
              </Badge>
            </span>
          </div>
          {account.last_synced_at && (
            <p className="text-xs text-muted-foreground">
              Last synced{" "}
              <time dateTime={account.last_synced_at}>
                {new Date(account.last_synced_at).toLocaleString()}
              </time>
            </p>
          )}
          {account.sync_state === "failed" && account.last_attempt_at && (
            <p className="text-xs text-muted-foreground">
              Last attempt{" "}
              <time dateTime={account.last_attempt_at}>
                {new Date(account.last_attempt_at).toLocaleString()}
              </time>
            </p>
          )}
          {account.sync_counts && (
            <p className="text-xs text-muted-foreground">
              {account.sync_counts.fetched} fetched ·{" "}
              {account.sync_counts.changed} changed ·{" "}
              {account.sync_counts.skipped} skipped
            </p>
          )}
          {account.sync_error && (
            <p className="text-xs text-muted-foreground">
              {failures[account.sync_error] ?? failures.sync_failed}
            </p>
          )}
          {setup?.addons?.includes("repositories") && available && (
            <GithubRepositories account={account} service={service} />
          )}
          {!isImport && (
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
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
              <RefreshCw aria-hidden /> {syncFunction?.label ?? "Sync now"}
            </Button>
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
      {available && setup?.help && (
        <p className="text-xs text-muted-foreground">{setup.help}</p>
      )}
      {available && helpUrl && (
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
      {isImport && available && (
        <ActivityImport
          module={module}
          setup={setup}
          service={service}
          running={accounts.some((account) => account.sync_state === "running")}
        />
      )}
      {available && setup?.kind === "credential" && setup.field && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (setup.field && credential.trim())
              void linkCredential(
                provider,
                setup.field,
                credential.trim(),
              ).then((linked) => {
                if (linked) setCredential("");
              });
          }}
        >
          <label className="grid gap-1.5 text-xs">
            {setup.label || `${title} credential`}
            <Input
              type="password"
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              autoComplete="off"
              maxLength={8192}
              required
            />
          </label>
          <Button type="submit" disabled={busy || !credential.trim()}>
            {needsLink
              ? `Reconnect ${title}`
              : accounts.length
                ? `Link another ${title} account`
                : `Link ${title}`}
          </Button>
        </form>
      )}
    </section>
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

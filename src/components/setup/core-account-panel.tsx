import { useState } from "react";
import { CircleAlert, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActivityImport } from "./activity-import";
import { GithubRepositories } from "./github-repositories";
import { PlaystationNpsso } from "@/components/connected-apps/playstation-npsso";
import type {
  CoreAccount,
  useCoreConnectorAccounts,
} from "./core-connector-accounts";
import { isOAuthProvider, moduleInfo, type ProviderKind } from "./setup-model";

const syncState: Record<CoreAccount["sync_state"], string> = {
  never: "Never synced",
  running: "Syncing",
  succeeded: "Synced",
  failed: "Sync failed",
};

const failures: Record<string, string> = {
  reconnect_required: "Reconnect this account to restore access.",
  rate_limited: "The provider is rate limiting requests. Try again later.",
  provider_unavailable: "This provider is unavailable on Core.",
  interrupted: "The sync was interrupted. Run it again.",
  sync_failed: "The sync failed. Try again.",
  invalid_input: "Check the file format or connector setup and try again.",
};

export function CoreAccountPanel({
  provider,
  service,
}: {
  provider: ProviderKind;
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [npsso, setNpsso] = useState("");
  const [pat, setPat] = useState("");
  const [showLink, setShowLink] = useState(false);
  const {
    data,
    busy,
    loadError,
    message,
    pending,
    reload,
    startOAuth,
    cancelOAuth,
    linkDevRev,
    linkGithub,
    linkPlayStation,
    sync,
  } = service;
  const accounts =
    data?.accounts.filter((account) => account.provider === provider) ?? [];
  const title = moduleInfo[provider].title;
  const isImport = provider === "youtube" || provider === "strava";
  const available = !!data?.providers[provider] && !loadError;
  const needsLink = accounts.some(
    (account) => account.sync_error === "reconnect_required",
  );

  return (
    <section
      className="grid min-w-0 gap-3"
      aria-label={`${moduleInfo[provider].title} accounts`}
    >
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
          {provider === "playstation"
            ? "PlayStation setup requires a Sony client configured on the Vox server."
            : `${title} setup is disabled on the Vox server.`}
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
          <p className="text-sm font-medium">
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
          {provider === "github" && available && (
            <GithubRepositories account={account} service={service} />
          )}
          {!isImport && (
            <Button
              variant="outline"
              size="sm"
              disabled={
                !available ||
                busy ||
                account.sync_state === "running" ||
                account.sync_error === "reconnect_required"
              }
              onClick={() => void sync(account.instance_id)}
            >
              <RefreshCw aria-hidden /> Sync now
            </Button>
          )}
        </div>
      ))}
      {isOAuthProvider(provider) && pending?.provider === provider && (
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
      {isOAuthProvider(provider) && !pending && available && (
        <Button disabled={busy} onClick={() => void startOAuth(provider)}>
          {needsLink
            ? `Reconnect ${title}`
            : accounts.length
              ? `Link another ${title} account`
              : `Link ${title}`}{" "}
          <ExternalLink aria-hidden />
        </Button>
      )}
      {provider === "steam" && available && (
        <p className="text-xs text-muted-foreground">
          Set Steam Game details to Public and allow playtime to be shown.
        </p>
      )}
      {isImport && available && (
        <ActivityImport
          key={provider}
          provider={provider}
          service={service}
          running={accounts.some((account) => account.sync_state === "running")}
        />
      )}
      {(provider === "devrev" || provider === "github") && available && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (pat.trim())
              void (
                provider === "github"
                  ? linkGithub(pat.trim())
                  : linkDevRev(pat.trim())
              ).then((linked) => {
                if (linked) setPat("");
              });
          }}
        >
          <label className="grid gap-1.5 text-xs">
            {provider === "github"
              ? "GitHub fine-grained personal access token"
              : "DevRev personal access token"}
            <Input
              type="password"
              value={pat}
              onChange={(event) => setPat(event.target.value)}
              autoComplete="off"
              maxLength={8192}
              required
            />
          </label>
          {provider === "github" && (
            <p className="text-xs text-muted-foreground">
              Grant access to the repositories you want to sync with read-only
              Contents and Pull requests permissions.
            </p>
          )}
          <Button type="submit" disabled={busy || !pat.trim()}>
            {accounts.length ? `Update ${title} token` : `Link ${title}`}
          </Button>
        </form>
      )}
      {provider === "playstation" &&
        available &&
        (!accounts.length || needsLink || showLink) && (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (npsso.trim())
                void linkPlayStation(npsso.trim()).then((linked) => {
                  if (linked) {
                    setNpsso("");
                    setShowLink(false);
                  }
                });
            }}
          >
            <PlaystationNpsso npsso={npsso} setNpsso={setNpsso} />
            <Button type="submit" disabled={busy || !npsso.trim()}>
              {needsLink ? "Reconnect PlayStation" : "Link PlayStation"}
            </Button>
          </form>
        )}
      {provider === "playstation" &&
        available &&
        !!accounts.length &&
        !needsLink &&
        !showLink && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setShowLink(true)}
          >
            Link another PlayStation account
          </Button>
        )}
    </section>
  );
}

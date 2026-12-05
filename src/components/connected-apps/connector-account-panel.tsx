import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Plug,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { WizConnectionPanel } from "@/components/wiz-connection-panel";
import { BrandMark } from "./brand-mark";
import { StatusPill } from "./status-pill";
import { StatusMessage } from "./status-message";
import { GmailHistorySection } from "./gmail-history-section";
import { TakeoutSection } from "./takeout-section";
import { PlaystationNpsso } from "./playstation-npsso";
import { MAPS_IMPORT, YOUTUBE_IMPORT } from "./takeout-configs";
import type { Connector } from "./types";
import { getBrand } from "./brands";
import { request, type useConnectorAccounts } from "./use-connector-accounts";

type PersonalPlaylists = {
  data?: {
    playlists?: {
      id?: string;
      name?: string;
      snippet?: { title?: string };
    }[];
    subscriptions?: unknown[];
  };
};

export function ConnectorAccountPanel({
  connector: openApp,
  accounts,
}: {
  connector: Connector;
  accounts: ReturnType<typeof useConnectorAccounts>;
}) {
  const {
    busy,
    connect,
    connections,
    importedHistory,
    message,
    pending,
    run: runOperation,
    setMessage,
    setWizStatus,
    spotifyRegistered,
    wizStatus,
  } = accounts;
  const run = async (operation: () => Promise<void>) => {
    await runOperation(operation);
  };
  const openBrand = getBrand(openApp.id);
  const openAccount = connections.find(
    (item) => item.connector_id === openApp.id,
  );
  const isSynced =
    openApp.id === "wiz"
      ? wizStatus.enabled
      : !!(
          openAccount ??
          (openApp.id === "youtube" ? importedHistory : undefined)
        )?.last_synced_at;
  const [consent, setConsent] = useState(false);
  const [historyConsent, setHistoryConsent] = useState(false);
  const [npsso, setNpsso] = useState("");
  const [personalData, setPersonalData] = useState<PersonalPlaylists | null>(
    null,
  );
  const [personalLoading, setPersonalLoading] = useState(false);
  const [personalError, setPersonalError] = useState("");

  const needsAttention =
    !!openAccount &&
    (!!openAccount.failure_code ||
      openAccount.authorization_state !== "authorized");

  useEffect(() => {
    let active = true;
    const id = openAccount?.id;
    const canRead =
      openAccount?.assistant_read &&
      openAccount.authorization_state === "authorized";
    const isPersonal = openApp?.id === "youtube";

    void Promise.resolve().then(async () => {
      if (!active) return;
      setPersonalData(null);
      setPersonalError("");
      setPersonalLoading(!!id && !!canRead && isPersonal);
      if (!id || !canRead || !isPersonal) return;
      try {
        const data = await request<PersonalPlaylists>(`connections/${id}/read`);
        if (active) setPersonalData(data);
      } catch {
        if (active)
          setPersonalError(
            "Could not read your account. Check authorization and try again.",
          );
      } finally {
        if (active) setPersonalLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [
    openAccount?.id,
    openAccount?.assistant_read,
    openAccount?.authorization_state,
    openApp?.id,
  ]);

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <BrandMark brand={openBrand} />
        <div className="min-w-0">
          <h3 className="font-medium">{openApp.name}</h3>
          <StatusPill synced={isSynced} attention={needsAttention} />
        </div>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {openApp.id === "youtube"
          ? "Import your watch history from a Google Takeout export."
          : openApp.description}
      </p>

      {pending && (
        <div className="grid gap-2 rounded-md border p-2">
          <p role="status" className="text-xs text-muted-foreground">
            Finish authorization in your browser.
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void accounts.cancelSetup()}
          >
            Cancel setup
          </Button>
        </div>
      )}

      {message && (
        <StatusMessage
          message={message}
          className="flex items-center gap-2 rounded-lg border border-ink/10 bg-ink/[0.04] px-3 py-2.5 text-sm"
        />
      )}

      {openApp.id === "wiz" ? (
        <WizConnectionPanel status={wizStatus} onStatusChange={setWizStatus} />
      ) : (
        <>
          {!openApp.available && openApp.id !== "youtube" && (
            <p className="rounded-lg bg-ink/[0.04] px-3 py-2 text-sm text-muted-foreground">
              {openApp.id === "spotify" && !spotifyRegistered
                ? "This server needs an update to support Spotify linking."
                : "Not configured on this server."}
            </p>
          )}

          {openApp.id === "spotify" && !openApp.available && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {openApp.id === "spotify" && !spotifyRegistered
                ? "The connected server does not yet expose the Spotify connector. Update the server connector service, then return here to connect your account."
                : `${openApp.name} account linking needs to be configured on this server. Once configured, connect your account here.`}
            </p>
          )}

          {openApp.id === "youtube" && (
            <TakeoutSection
              cfg={YOUTUBE_IMPORT}
              importedAccount={importedHistory}
              historyConsent={historyConsent}
              setHistoryConsent={setHistoryConsent}
              busy={busy}
              run={run}
              setMessage={setMessage}
            />
          )}
          {openApp.id === "gmail" && openAccount && <GmailHistorySection />}
          {openApp.id === "maps_timeline" && (
            <TakeoutSection
              cfg={MAPS_IMPORT}
              importedAccount={openAccount}
              historyConsent={historyConsent}
              setHistoryConsent={setHistoryConsent}
              busy={busy}
              run={run}
              setMessage={setMessage}
            />
          )}

          {personalLoading && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2 className="size-4 animate-spin" />
              Reading your account…
            </p>
          )}
          {personalError && (
            <p role="status" className="text-sm text-warning">
              {personalError}
            </p>
          )}
          {personalData?.data?.playlists && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium">Your YouTube playlists</h3>
              <ul className="space-y-2 text-sm">
                {personalData.data.playlists.slice(0, 10).map((item, index) => (
                  <li
                    key={item.id ?? index}
                    className="rounded-lg bg-ink/[0.04] px-3 py-2"
                  >
                    {item.snippet?.title ?? item.name ?? "Untitled"}
                  </li>
                ))}
                {!personalData.data.playlists.length && (
                  <li className="text-muted-foreground">
                    No playlists returned.
                  </li>
                )}
              </ul>
            </div>
          )}

          {openAccount && (
            <div className="space-y-3">
              <dl className="grid gap-px overflow-hidden rounded-lg border border-ink/10 bg-ink/10 text-sm">
                <div className="bg-modal p-3.5">
                  <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Account
                  </dt>
                  <dd className="mt-1 truncate">
                    {openAccount.account_display_id || "Connected account"}
                  </dd>
                </div>
                <div className="bg-modal p-3.5">
                  <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Last synced
                  </dt>
                  <dd className="mt-1">
                    {openAccount.last_synced_at
                      ? new Date(openAccount.last_synced_at).toLocaleString()
                      : "Not yet synced"}
                  </dd>
                </div>
              </dl>
              {openAccount.failure_code && (
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning"
                >
                  <AlertTriangle className="size-4 shrink-0" />
                  {openAccount.failure_code === "reconnect_required" ||
                  openAccount.failure_code === "consent_required"
                    ? "Reconnect this account to restore access."
                    : "The last sync failed. Try refreshing."}
                </p>
              )}
              <div className="grid gap-2">
                {(["sync_timeline", "assistant_read"] as const)
                  .filter((key) =>
                    openApp.supported_features.includes(
                      key === "sync_timeline" ? "timeline_sync" : key,
                    ),
                  )
                  .map((key) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-ink/10 bg-ink/[0.03] px-3.5 py-3 text-sm transition hover:border-ink/20"
                    >
                      <Checkbox
                        checked={openAccount[key]}
                        disabled={busy}
                        onCheckedChange={(v) =>
                          void run(async () => {
                            await request(
                              `connections/${openAccount.id}/preferences`,
                              { [key]: v === true },
                            );
                          })
                        }
                      />
                      {key === "sync_timeline"
                        ? "Sync to timeline"
                        : "Allow assistant reads"}
                    </label>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  className="gap-2"
                  disabled={
                    busy ||
                    !openAccount.sync_timeline ||
                    openAccount.authorization_state !== "authorized"
                  }
                  onClick={() =>
                    void run(async () => {
                      if (["spotify", "youtube"].includes(openApp.id)) {
                        setPersonalData(
                          await request<PersonalPlaylists>(
                            `connections/${openAccount.id}/read`,
                          ),
                        );
                        setPersonalError("");
                      }
                      await request(`connections/${openAccount.id}/refresh`);
                      setMessage("Timeline refreshed.");
                    })
                  }
                >
                  <RefreshCw className={cn("size-4", busy && "animate-spin")} />
                  Refresh now
                </Button>
                <Button
                  variant="outline"
                  className="gap-2"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await request(`connections/${openAccount.id}/disconnect`);
                      setMessage("Disconnected. Imported spans are retained.");
                    })
                  }
                >
                  <Unplug className="size-4" />
                  Disconnect
                </Button>
              </div>
            </div>
          )}

          {openApp.id === "steam" && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Sign in through Steam. Set Game details to Public and allow
              playtime to be visible. Vox checks every 15 minutes and records
              newly observed playtime, not exact session start and end times.
              Existing lifetime totals are not added as new activity.
            </p>
          )}

          {openApp.id === "playstation" && (
            <PlaystationNpsso npsso={npsso} setNpsso={setNpsso} />
          )}

          {openApp.id === "swiggy" && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {openApp.available
                ? `Authorize your ${openApp.name} account in your browser. Vox reads real orders and renews access when the provider supports it. If authorization expires, reconnect here.`
                : `${openApp.name} account linking requires provider approval before it can be enabled.`}
            </p>
          )}

          {openApp.id !== "youtube" && (
            <>
              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 text-sm transition",
                  consent
                    ? "border-success/30 bg-success/[0.06]"
                    : "border-ink/10 bg-ink/[0.03] hover:border-ink/20",
                )}
              >
                <ShieldCheck
                  className={cn(
                    "mt-0.5 size-5 shrink-0",
                    consent ? "text-success" : "text-muted-foreground",
                  )}
                />
                <span className="flex-1 leading-relaxed text-foreground/90">
                  I allow Vox to sync activity to my timeline and read connected
                  account data when helping me. I can turn either use off
                  independently.
                </span>
                <Checkbox
                  checked={consent}
                  onCheckedChange={(v) => setConsent(v === true)}
                  className="mt-0.5"
                />
              </label>

              <Button
                className="h-11 w-full gap-2 rounded-lg"
                variant="secondary"
                disabled={
                  busy ||
                  !!pending ||
                  !consent ||
                  !openApp.available ||
                  (openApp.id === "playstation" && !npsso.trim())
                }
                onClick={() => {
                  void connect(openApp.id, consent, npsso).then((linked) => {
                    if (linked) setNpsso("");
                  });
                }}
              >
                <Plug className="size-4" />
                {openAccount ? "Reconnect" : `Connect ${openApp.name}`}
              </Button>
              {!consent && (
                <p className="-mt-3 text-center text-xs text-muted-foreground">
                  Accept the consent above to connect.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

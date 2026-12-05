import { useCallback, useEffect, useRef, useState } from "react";
import { platform } from "@/platform";
import type { WizStatus } from "@/platform/ports";
import { errorMessage } from "@/lib/errors";
import { KNOWN_CONNECTORS, wizConnector } from "./brands";
import type { Connection, Connector, Setup } from "./types";

const PENDING_KEY = "vox.pending-connection-setup";

const failureMessage = (detail: string) => {
  const status = /failed: (\d{3})/.exec(detail)?.[1];
  if (status === "401" || status === "403")
    return "Your session has expired. Sign in again and retry.";
  if (status === "409")
    return "A sync is already running for this account. Try again in a minute.";
  if (status === "400")
    return "Vox couldn't use this request. For watch history, choose an English Google Takeout watch-history file with recent watches.";
  if (status === "413")
    return "This file is too large for the server. Try a smaller export.";
  if (status && status.startsWith("5"))
    return "The Vox server isn't responding right now. Try again in a moment.";
  return "Something went wrong. Check your connection and try again.";
};

export const request = <T>(path: string, body?: unknown) =>
  platform().http.request<T>({
    method: "POST",
    path: `/v1/me/${path}`,
    body,
    timeoutMs: 120000,
  });

export function useConnectorAccounts() {
  const [connectors, setConnectors] = useState<Connector[]>(() => [
    ...KNOWN_CONNECTORS,
    wizConnector(),
  ]);
  const [spotifyRegistered, setSpotifyRegistered] = useState(false);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [pending, setPending] = useState<string | null>(() =>
    localStorage.getItem(PENDING_KEY),
  );
  const [wizStatus, setWizStatus] = useState<WizStatus>({
    enabled: false,
    devices: [],
  });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const inProgress = useRef(false);

  const reload = useCallback(async () => {
    try {
      void (
        platform()
          .wiz?.getStatus()
          .catch(() => ({ enabled: false, devices: [] })) ??
        Promise.resolve({ enabled: false, devices: [] })
      ).then(setWizStatus);

      const [apps, accounts] = await Promise.all([
        request<Connector[]>("connectors/list").catch(() => []),
        request<Connection[]>("connections/list").catch(() => []),
      ]);

      setSpotifyRegistered((apps || []).some((app) => app.id === "spotify"));
      const merged = (apps || []).filter(
        (app) => !["youtube_history", "philips_hue", "wiz"].includes(app.id),
      );

      for (const known of KNOWN_CONNECTORS) {
        const idx = merged.findIndex((a) => a.id === known.id);
        if (idx === -1) {
          merged.push(known);
        } else {
          merged[idx] = { ...known, ...merged[idx] };
        }
      }
      merged.push(wizConnector());
      setConnectors(merged);
      setConnections(
        (accounts || []).filter(
          (account) => !["philips_hue", "wiz"].includes(account.connector_id),
        ),
      );
    } catch {
      setConnectors([...KNOWN_CONNECTORS, wizConnector()]);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve()
      .then(reload)
      .finally(() => setLoading(false));
  }, [reload]);

  useEffect(() => {
    if (!pending) return;
    let active = true;

    const poll = async () => {
      if (inProgress.current) return;
      inProgress.current = true;
      try {
        const status = await request<{ status: string; error?: string }>(
          `connections/setup/${pending}/status`,
        );
        if (!active) return;
        if (!["pending", "exchanging"].includes(status.status)) {
          localStorage.removeItem(PENDING_KEY);
          setPending(null);
          setMessage(
            status.status === "authorized"
              ? "Account connected."
              : "Setup ended. Start again to connect your account.",
          );
          await reload();
        }
      } catch (error) {
        if (active && error instanceof Error && /\b404\b/.test(error.message)) {
          localStorage.removeItem(PENDING_KEY);
          setPending(null);
          setMessage("This setup is no longer available. Start again.");
        } else if (active) {
          setMessage(
            "Waiting for connection status. Return here after authorization.",
          );
        }
      } finally {
        inProgress.current = false;
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    const resume = () => {
      if (document.visibilityState === "visible") void poll();
    };

    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [pending, reload]);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await operation();
      await reload();
      return true;
    } catch (err) {
      setMessage(failureMessage(errorMessage(err)));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const connect = (id: string, consent: boolean, npsso: string) =>
    run(async () => {
      if (
        ["oauth2", "openid"].includes(
          connectors.find((app) => app.id === id)?.auth_type ?? "",
        ) &&
        !platform().browser
      ) {
        throw new Error("Browser unavailable");
      }
      const setup = await request<Setup>("connections/start", {
        connector_id: id,
        consent,
        ...(id === "playstation" ? { npsso } : {}),
      });
      if (setup.setup_id && setup.authorization_url) {
        const browser = platform().browser;
        if (!browser) throw new Error("Browser unavailable");
        localStorage.setItem(PENDING_KEY, setup.setup_id);
        setPending(setup.setup_id);
        await browser.openExternal(setup.authorization_url);
      } else {
        setMessage("Account connected.");
      }
    });

  const importedHistory = connections.find(
    (account) => account.connector_id === "youtube_history",
  );

  return {
    connectors,
    connections,
    spotifyRegistered,
    pending,
    wizStatus,
    setWizStatus,
    busy,
    loading,
    message,
    setMessage,
    run,
    connect,
    importedHistory,
    cancelSetup: () =>
      pending &&
      run(async () => {
        await request(`connections/setup/${pending}/cancel`);
        localStorage.removeItem(PENDING_KEY);
        setPending(null);
      }),
  };
}

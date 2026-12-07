import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/errors";
import { platform } from "@/platform";
import {
  isOAuthProvider,
  moduleInfo,
  parseTopology,
  type OAuthProvider,
  type ProviderKind,
  type Topology,
} from "./setup-model";
import {
  clearBufferedCanvasActivity,
  publishCanvasActivity,
} from "./canvas-activity";

export type CoreAccount = {
  instance_id: string;
  provider: ProviderKind;
  account_id: string;
  display_name: string | null;
  sync_state: "never" | "running" | "succeeded" | "failed";
  sync_error: string | null;
  last_attempt_at: string | null;
  last_synced_at: string | null;
  sync_counts: { fetched: number; changed: number; skipped: number } | null;
  last_record_change_id?: string | null;
  last_record_change_at?: string | null;
};

export type GithubRepositories = {
  repositories: { id: number; full_name: string; private: boolean }[];
  selected: string[];
};

type PendingLink = { provider: OAuthProvider; id: string };

type AccountIndex = {
  providers: Record<ProviderKind, boolean>;
  accounts: CoreAccount[];
};

type TopologyState =
  | { status: "loading" | "unavailable" }
  | { status: "ready"; snapshot: Topology };

const base = "/v1/connector-accounts";
const request = <T>(
  method: "GET" | "POST" | "DELETE",
  path = "",
  body?: unknown,
) =>
  platform().http.request<T>({
    method,
    path: base + path,
    body,
    timeoutMs: method === "POST" ? 75_000 : 12_000,
  });

export async function askAgent(message: string) {
  const result = await request<{ reply: unknown }>("POST", "/agent/chat", { message });
  if (typeof result?.reply !== "string") throw new Error("Invalid Agent reply");
  return result.reply;
}

function statusCode(error: unknown) {
  return /failed: (\d{3})/.exec(errorMessage(error))?.[1];
}

function requestMessage(error: unknown) {
  switch (statusCode(error)) {
    case "400":
      return "Check the connector input and try again.";
    case "401":
      return "Sign in again to access your connector accounts.";
    case "404":
      return "This connector service is unavailable on the configured Core server.";
    case "409":
      return "This request is no longer available or is already running.";
    case "413":
      return "The import file is too large.";
    case "422":
      return "The provider rejected the authorization. Link your account again.";
    case "429":
      return "The provider is rate limiting requests. Try again later.";
    default:
      return "Could not reach the connector service or complete the request. Try again.";
  }
}

export function useCoreConnectorAccounts(accountId: string) {
  const key = `vox.spotify-link.v1:${accountId}`;
  const [pending, setPending] = useState<PendingLink | null>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      if (/^[0-9a-f-]{36}$/i.test(raw)) return { provider: "spotify", id: raw };
      const saved = JSON.parse(raw);
      return isOAuthProvider(saved?.provider) && typeof saved?.id === "string"
        ? saved
        : null;
    } catch {
      return null;
    }
  });
  const [data, setData] = useState<AccountIndex | null>(null);
  const [topology, setTopology] = useState<TopologyState>({ status: "loading" });
  const [liveConnected, setLiveConnected] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const revision = useRef({ request: 0 });
  const topologyRevision = useRef(0);

  const reloadTopology = useCallback(async () => {
    const current = ++topologyRevision.current;
    try {
      const snapshot = parseTopology(await request<unknown>("GET", "/topology"));
      if (topologyRevision.current === current) setTopology({ status: "ready", snapshot });
    } catch {
      if (topologyRevision.current === current) setTopology({ status: "unavailable" });
    }
  }, []);

  const reload = useCallback(async () => {
    const current = ++revision.current.request;
    void reloadTopology();
    try {
      const snapshot = await request<AccountIndex>("GET");
      if (
        !Array.isArray(snapshot?.accounts) ||
        typeof snapshot.providers?.spotify !== "boolean" ||
        typeof snapshot.providers?.playstation !== "boolean"
      )
        throw new Error("Invalid connector account response");
      if (revision.current.request === current) {
        setData(snapshot);
        setLoadError("");
      }
    } catch (error) {
      if (revision.current.request === current)
        setLoadError(requestMessage(error));
    }
  }, [reloadTopology]);

  const savePending = useCallback(
    (setup: PendingLink | null) => {
      setPending(setup);
      try {
        if (setup) localStorage.setItem(key, JSON.stringify(setup));
        else localStorage.removeItem(key);
      } catch {
        // The active canvas can still track a setup for this session.
      }
    },
    [key],
  );

  const hasRunningSync =
    data?.accounts.some((account) => account.sync_state === "running") ?? false;
  const hasLinkedAccount = Boolean(data?.accounts.length);

  useEffect(() => {
    let active = true;
    let receivedStatus = false;
    const live = platform().live;
    const unsubscribe = live.subscribe((event) => {
      if (
        event.type === "canvas_stream" &&
        typeof event.connected === "boolean"
      ) {
        receivedStatus = true;
        setLiveConnected(event.connected);
        if (event.connected) void reload();
      } else if (!document.hidden) {
        if (event.type === "connector_status") void reload();
        else publishCanvasActivity(event);
      }
    });
    void live
      .canvasConnected?.()
      .then((connected) => {
        if (active && !receivedStatus) setLiveConnected(connected);
      })
      .catch(() => {});
    return () => {
      active = false;
      unsubscribe();
      clearBufferedCanvasActivity();
    };
  }, [reload, accountId]);

  useEffect(() => {
    const requests = revision.current;
    const permissionRequests = topologyRevision;
    void Promise.resolve().then(reload);
    const onFocus = () => void reload();
    const timer = window.setInterval(() => {
      if (!document.hidden) void reloadTopology();
    }, 15_000);
    window.addEventListener("focus", onFocus);
    return () => {
      ++requests.request;
      ++permissionRequests.current;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload, reloadTopology]);

  useEffect(() => {
    if (!pending && (!hasLinkedAccount || liveConnected)) return;
    let active = true;
    let checking = false;
    const poll = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        if (pending) {
          const state = await request<{ status: string }>(
            "GET",
            `/${pending.provider}/setup/${pending.id}`,
          );
          if (!active) return;
          if (state.status !== "pending" && state.status !== "exchanging") {
            savePending(null);
            setMessage(
              state.status === "authorized"
                ? `${moduleInfo[pending.provider].title} connected.`
                : "Setup ended. Start again to connect.",
            );
          }
        }
        if (active) await reload();
      } catch (error) {
        if (active && pending && statusCode(error) === "404") {
          savePending(null);
          setMessage("Setup expired. Start again to connect.");
        }
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(
      () => void poll(),
      pending || hasRunningSync ? 2000 : 5000,
    );
    const onFocus = () => {
      if (pending) void poll();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [
    pending,
    hasLinkedAccount,
    hasRunningSync,
    liveConnected,
    reload,
    savePending,
  ]);

  async function run(operation: () => Promise<void>) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      await operation();
      return true;
    } catch (error) {
      setMessage(requestMessage(error));
      return false;
    } finally {
      await reload();
      busyRef.current = false;
      setBusy(false);
    }
  }

  return {
    data,
    topology,
    loadError,
    message,
    busy,
    pending,
    reload,
    startOAuth: (provider: OAuthProvider) =>
      run(async () => {
        const browser = platform().browser;
        if (!browser) throw new Error("Browser unavailable");
        const setup = await request<{ id: string; url: string }>(
          "POST",
          `/${provider}/start`,
        );
        savePending({ id: setup.id, provider });
        await browser.openExternal(setup.url);
      }),
    cancelOAuth: () =>
      run(async () => {
        if (!pending) return;
        await request("DELETE", `/${pending.provider}/setup/${pending.id}`);
        savePending(null);
        setMessage("Setup cancelled.");
      }),
    linkPlayStation: (npsso: string) =>
      run(async () => {
        await request("POST", "/playstation/link", { npsso });
        setMessage("PlayStation connected.");
      }),
    linkDevRev: (pat: string) =>
      run(async () => {
        await request("POST", "/devrev/link", { pat });
        setMessage("DevRev connected.");
      }),
    linkGithub: (pat: string) =>
      run(async () => {
        await request("POST", "/github/link", { pat });
        setMessage("GitHub connected. Choose repositories to backfill.");
      }),
    githubRepositories: async (instance: string) => {
      try {
        return await request<GithubRepositories>(
          "GET",
          `/${instance}/github-repositories`,
        );
      } catch (error) {
        throw new Error(requestMessage(error), { cause: error });
      }
    },
    saveGithubRepositories: (instance: string, selected: string[]) =>
      run(async () => {
        await request("POST", `/${instance}/github-repositories`, { selected });
      }),
    importActivity: (provider: "youtube" | "strava", contents: string) =>
      run(async () => {
        await request("POST", `/${provider}/import`, { contents });
        setMessage("Import started.");
      }),
    sync: (instance: string) =>
      run(async () => {
        await request("POST", `/${instance}/sync`);
      }),
  };
}

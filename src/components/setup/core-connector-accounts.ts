import { useCallback, useEffect, useRef, useState } from "react";
import { timelineDays } from "@/features/timeline/day-store";
import { errorMessage } from "@/lib/errors";
import { platform } from "@/platform";
import {
  parseModuleLinks,
  parseTopology,
  type ConnectorContract,
  type ModuleLink,
  type ModuleLinkInput,
  type Topology,
} from "./setup-model";
import {
  clearBufferedCanvasActivity,
  publishCanvasActivity,
} from "./canvas-activity";

export type CoreAccount = {
  instance_id: string;
  provider: string;
  account_id: string;
  display_name: string | null;
  sync_state: "never" | "running" | "paused" | "succeeded" | "failed";
  sync_error: string | null;
  last_attempt_at: string | null;
  last_synced_at: string | null;
  sync_counts: SyncCounts | null;
  last_record_change_id?: string | null;
  last_record_change_at?: string | null;
};

export type SyncCounts = { fetched: number; changed: number; skipped: number };

export type ConnectorRun = {
  id: string;
  account: string;
  account_instance_id: string;
  origin: "manual" | "scheduled" | "import";
  started_at: string;
  deadline: string;
  finished_at: string | null;
  state: "running" | "paused" | "succeeded" | "failed" | "interrupted";
  error_code: string | null;
  counts: SyncCounts | null;
  steps: {
    at: string;
    detail: {
      stage:
        "scanning" | "resuming" | "page_saved" | "unit_completed" | "paused";
      unit: string;
      page: number;
      completed: number;
      total: number;
      counts: SyncCounts;
    };
  }[];
};

export async function getConnectorRuns(
  provider: string,
): Promise<ConnectorRun[]> {
  const result = await request<{ runs: ConnectorRun[] }>(
    "GET",
    `/${segment(provider)}/runs`,
  );
  if (!Array.isArray(result?.runs))
    throw new Error("Invalid connector history response");
  return result.runs;
}

export type GithubRepositories = {
  repositories: { id: number; full_name: string; private: boolean }[];
  selected: string[];
};

type PendingLink = { provider: string; id: string };

type AccountIndex = {
  accounts: CoreAccount[];
};

function isPathSegment(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value);
}

function segment(value: string) {
  if (!isPathSegment(value)) throw new Error("Invalid connector route");
  return value;
}

type TopologyState =
  | { status: "loading" | "unavailable" }
  | { status: "ready"; snapshot: Topology };

const base = "/v1/connector-accounts";
const request = <T>(
  method: "GET" | "POST" | "DELETE",
  path = "",
  body?: unknown,
  timeoutMs = method === "POST" ? 75_000 : 12_000,
) =>
  platform().http.request<T>({
    method,
    path: base + path,
    body,
    timeoutMs,
  });

export type AgentIdentity = { name: string; persona: string; voice: string };

export function getAgentIdentity() {
  return request<AgentIdentity>("GET", "/agent/identity");
}

export function saveAgentIdentity(identity: AgentIdentity) {
  return request<AgentIdentity>("POST", "/agent/identity", identity);
}

export type MeetingReference = {
  meeting_id: string;
  title: string;
  created_ms: number;
  start_ms: number | null;
  projection: "summary" | "transcript";
};
export async function askAgent(
  message: string,
  activitySource?: string,
  timezone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  meetingsOnly = false,
) {
  const result = await request<{
    reply: unknown;
    references?: MeetingReference[];
  }>("POST", "/agent/chat", {
    timezone,
    meetings_only: meetingsOnly,
    message,
    activity_source: activitySource,
  });
  if (typeof result?.reply !== "string") throw new Error("Invalid Agent reply");
  return { reply: result.reply, references: result.references ?? [] };
}

export function invokeConnectorFunction(
  provider: string,
  id: string,
  args: unknown,
) {
  return request<unknown>(
    "POST",
    `/${segment(provider)}/functions/${segment(id)}`,
    args,
  );
}

export function statusCode(error: unknown) {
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

export function useCoreConnectorAccounts(
  accountId: string,
  enabled: boolean,
  visible: boolean,
) {
  const key = `vox.connector-link.v1:${accountId}`;
  const legacyKey = `vox.spotify-link.v1:${accountId}`;
  const [pending, setPending] = useState<PendingLink | null>(() => {
    try {
      const raw = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      return isPathSegment(saved?.provider) && isPathSegment(saved?.id)
        ? { provider: saved.provider, id: saved.id }
        : null;
    } catch {
      return null;
    }
  });
  const [data, setData] = useState<AccountIndex | null>(null);
  const [moduleLinks, setModuleLinks] = useState<ModuleLink[] | null>();
  const [topology, setTopology] = useState<TopologyState>({
    status: "loading",
  });
  const [liveConnected, setLiveConnected] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const revision = useRef({ request: 0 });
  const topologyRevision = useRef(0);
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const snapshotSupported = useRef(true);
  const previousAccounts = useRef<Map<string, CoreAccount> | null>(null);
  const canvasVisible = useRef(visible);

  const reloadTopology = useCallback(async () => {
    const current = ++topologyRevision.current;
    try {
      const snapshot = parseTopology(
        await request<unknown>("GET", "/topology"),
      );
      if (topologyRevision.current !== current) return;
      setTopology({ status: "ready", snapshot });
    } catch {
      if (topologyRevision.current === current)
        setTopology({ status: "unavailable" });
    }
  }, []);

  const reload = useCallback(() => {
    if (reloadInFlight.current) return reloadInFlight.current;
    const current = ++revision.current.request;
    const permissions = ++topologyRevision.current;

    const applyAccounts = (snapshot: AccountIndex) => {
      if (!Array.isArray(snapshot?.accounts))
        throw new Error("Invalid connector account response");
      if (revision.current.request === current) {
        const previous = previousAccounts.current;
        previousAccounts.current = new Map(
          snapshot.accounts.map((account) => [account.instance_id, account]),
        );
        const notifications = platform().notifications;
        if (previous && notifications) {
          for (const account of snapshot.accounts) {
            if (account.sync_state !== "failed") continue;
            const earlier = previous.get(account.instance_id);
            if (
              earlier?.sync_state === "failed" &&
              earlier.last_attempt_at === account.last_attempt_at
            )
              continue;
            void notifications
              .connectorSyncFailed(account.instance_id, account.provider)
              .catch(() => {});
          }
        }
        setData(snapshot);
        setLoadError("");
      }
    };

    const refreshLegacy = async () => {
      const topologyRequest = reloadTopology();
      const linksRequest = request<unknown>("GET", "/module-links")
        .then((result) => {
          const links = parseModuleLinks(result);
          if (revision.current.request === current) setModuleLinks(links);
        })
        .catch(() => {
          if (revision.current.request === current) setModuleLinks(null);
        });
      try {
        applyAccounts(await request<AccountIndex>("GET"));
      } catch (error) {
        if (revision.current.request === current)
          setLoadError(requestMessage(error));
      }
      await Promise.all([topologyRequest, linksRequest]);
    };

    const refresh = (async () => {
      if (!snapshotSupported.current) return refreshLegacy();
      try {
        const snapshot = await request<{
          accounts: CoreAccount[];
          topology: unknown;
          module_links: unknown;
        }>("GET", "/snapshot");
        applyAccounts(snapshot);
        if (revision.current.request === current) {
          try {
            setModuleLinks(parseModuleLinks(snapshot.module_links));
          } catch {
            setModuleLinks(null);
          }
        }
        if (topologyRevision.current === permissions) {
          try {
            setTopology({
              status: "ready",
              snapshot: parseTopology(snapshot.topology),
            });
          } catch {
            setTopology({ status: "unavailable" });
          }
        }
      } catch (error) {
        if (revision.current.request !== current) return;
        if (statusCode(error) === "404") {
          // Keep working with older Core installations without probing them on every poll.
          snapshotSupported.current = false;
          await refreshLegacy();
          return;
        }
        setLoadError(requestMessage(error));
        if (topologyRevision.current === permissions)
          setTopology((previous) =>
            previous.status === "ready" ? previous : { status: "unavailable" },
          );
      }
    })();
    const tracked = refresh.finally(() => {
      if (reloadInFlight.current === tracked) reloadInFlight.current = null;
    });
    reloadInFlight.current = tracked;
    return tracked;
  }, [reloadTopology]);

  const savePending = useCallback(
    (setup: PendingLink | null) => {
      setPending(setup);
      try {
        if (setup) localStorage.setItem(key, JSON.stringify(setup));
        else localStorage.removeItem(key);
        localStorage.removeItem(legacyKey);
      } catch {
        // The active canvas can still track a setup for this session.
      }
    },
    [key, legacyKey],
  );

  const hasRunningSync =
    data?.accounts.some((account) => account.sync_state === "running") ?? false;
  const hasLinkedAccount = Boolean(data?.accounts.length);

  useEffect(() => {
    canvasVisible.current = visible;
    if (!visible) clearBufferedCanvasActivity();
  }, [visible]);

  const observeStatus = enabled || visible;
  useEffect(() => {
    if (!observeStatus) return;
    let listening = true;
    let receivedStatus = false;
    let refreshPending = false;
    const live = platform().live;

    async function refreshAfterStatus() {
      if (refreshPending) return;
      refreshPending = true;
      try {
        await reloadInFlight.current;
      } finally {
        refreshPending = false;
      }
      if (listening) void reload();
    }
    const unsubscribe = live.subscribe((event) => {
      if (
        event.type === "canvas_stream" &&
        typeof event.connected === "boolean"
      ) {
        receivedStatus = true;
        setLiveConnected(event.connected);
        if (event.connected) void refreshAfterStatus();
      } else if (event.type === "connector_status") {
        void refreshAfterStatus();
      } else if (canvasVisible.current && !document.hidden) {
        publishCanvasActivity(event);
      }
    });
    void live
      .canvasConnected?.()
      .then((connected) => {
        if (listening && !receivedStatus) setLiveConnected(connected);
      })
      .catch(() => {});
    return () => {
      listening = false;
      unsubscribe();
      clearBufferedCanvasActivity();
    };
  }, [observeStatus, reload]);

  useEffect(() => {
    if (!enabled) return;
    const requests = revision.current;
    const permissionRequests = topologyRevision;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void reload();
    });
    return () => {
      active = false;
      ++requests.request;
      ++permissionRequests.current;
      reloadInFlight.current = null;
    };
  }, [enabled, reload]);

  useEffect(() => {
    if (!visible) return;
    void reload();
    const onFocus = () => void reload();
    const timer = window.setInterval(() => {
      if (!document.hidden && !reloadInFlight.current) void reloadTopology();
    }, 15_000);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload, reloadTopology, visible]);

  useEffect(() => {
    if (
      (!enabled && !visible) ||
      (!pending && (!hasLinkedAccount || liveConnected))
    )
      return;
    let polling = true;
    let checking = false;
    const poll = async () => {
      if (checking) return;
      checking = true;
      try {
        if (pending && visible && !document.hidden) {
          const state = await request<{ status: string }>(
            "GET",
            `/${segment(pending.provider)}/setup/${segment(pending.id)}`,
          );
          if (!polling) return;
          if (state.status !== "pending" && state.status !== "exchanging") {
            savePending(null);
            setMessage(
              state.status === "authorized"
                ? "Account connected."
                : "Setup ended. Start again to connect.",
            );
          }
        }
        if (polling) await reload();
      } catch (error) {
        if (polling && pending && statusCode(error) === "404") {
          savePending(null);
          setMessage("Setup expired. Start again to connect.");
        }
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(
      () => void poll(),
      hasRunningSync || (visible && pending) ? 2000 : visible ? 5000 : 15000,
    );
    const onFocus = () => {
      if (pending) void poll();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      polling = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [
    enabled,
    visible,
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
      // A refresh started before a write may have captured the old server state.
      await reloadInFlight.current;
      await reload();
      busyRef.current = false;
      setBusy(false);
    }
  }

  return {
    data,
    moduleLinks,
    topology,
    loadError,
    liveConnected,
    message,
    busy,
    pending,
    reload,
    startOAuth: (provider: string) =>
      run(async () => {
        const browser = platform().browser;
        if (!browser) throw new Error("Browser unavailable");
        const setup = await request<{ id: string; url: string }>(
          "POST",
          `/${segment(provider)}/start`,
        );
        const destination = new URL(setup.url);
        if (
          destination.protocol !== "https:" ||
          destination.username ||
          destination.password ||
          !isPathSegment(setup.id)
        )
          throw new Error("Invalid authorization response");
        savePending({ id: setup.id, provider });
        await browser.openExternal(destination.href);
      }),
    cancelOAuth: () =>
      run(async () => {
        if (!pending) return;
        await request(
          "DELETE",
          `/${segment(pending.provider)}/setup/${segment(pending.id)}`,
        );
        savePending(null);
        setMessage("Setup cancelled.");
      }),
    linkCredential: (provider: string, field: string, value: string) =>
      run(async () => {
        await request("POST", `/${segment(provider)}/link`, {
          [segment(field)]: value,
        });
        setMessage("Account connected.");
      }),
    connectModule: (link: ModuleLinkInput) =>
      run(async () => {
        await request("POST", "/module-links", link);
        setMessage("Modules connected.");
      }),
    disconnectModule: (id: string) =>
      run(async () => {
        await request("DELETE", `/module-links/${segment(id)}`);
        timelineDays.invalidate({ dropCachedData: true });
        setMessage("Module connection removed.");
      }),
    saveModuleContract: (module: string, contract: ConnectorContract) =>
      run(async () => {
        await request("POST", `/${segment(module)}/contract`, contract);
        setMessage("Module contract saved.");
      }),
    githubRepositories: async (instance: string) => {
      try {
        return await request<GithubRepositories>(
          "GET",
          `/${segment(instance)}/github-repositories`,
          undefined,
          60_000,
        );
      } catch (error) {
        throw new Error(requestMessage(error), { cause: error });
      }
    },
    saveGithubRepositories: (instance: string, selected: string[]) =>
      run(async () => {
        await request("POST", `/${segment(instance)}/github-repositories`, {
          selected,
        });
      }),
    importActivity: (provider: string, contents: string, functionId?: string) =>
      run(async () => {
        if (functionId)
          await invokeConnectorFunction(provider, functionId, { contents });
        else
          await request("POST", `/${segment(provider)}/import`, { contents });
        setMessage("Import started.");
      }),
    sync: (instance: string, provider?: string, functionId?: string) =>
      run(async () => {
        if (provider && functionId)
          await invokeConnectorFunction(provider, functionId, {
            instance_id: instance,
          });
        else await request("POST", `/${segment(instance)}/sync`);
      }),
  };
}

export type PhoneLink = { verified: string | null; pending: string | null };

export function getPhoneLink() {
  return request<PhoneLink>("GET", "/agent/phone");
}

export function updatePhoneLink(input: { number: string } | { code: string }) {
  return request("POST", "/agent/phone", input);
}

export type MeetingAccess = { summary: boolean; transcript: boolean };

export function getMeetingAccess() {
  return request<MeetingAccess>("GET", "/meetings/access");
}

export function setMeetingAccess(access: Partial<MeetingAccess>) {
  return request<MeetingAccess>("POST", "/meetings/access", access);
}

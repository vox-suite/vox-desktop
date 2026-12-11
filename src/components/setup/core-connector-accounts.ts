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
) =>
  platform().http.request<T>({
    method,
    path: base + path,
    body,
    timeoutMs: method === "POST" ? 75_000 : 12_000,
  });

export type AgentIdentity = { name: string; persona: string; voice: string };

export function getAgentIdentity() {
  return request<AgentIdentity>("GET", "/agent/identity");
}

export function saveAgentIdentity(identity: AgentIdentity) {
  return request<AgentIdentity>("POST", "/agent/identity", identity);
}

export async function askAgent(message: string, activitySource?: string) {
  const result = await request<{ reply: unknown }>("POST", "/agent/chat", {
    message,
    activity_source: activitySource,
  });
  if (typeof result?.reply !== "string") throw new Error("Invalid Agent reply");
  return result.reply;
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

export function useCoreConnectorAccounts(accountId: string, active: boolean) {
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

  const reload = useCallback(async () => {
    const current = ++revision.current.request;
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
      const snapshot = await request<AccountIndex>("GET");
      if (!Array.isArray(snapshot?.accounts))
        throw new Error("Invalid connector account response");
      if (revision.current.request === current) {
        setData(snapshot);
        setLoadError("");
      }
    } catch (error) {
      if (revision.current.request === current)
        setLoadError(requestMessage(error));
    }
    await Promise.all([topologyRequest, linksRequest]);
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
    if (!active) return;
    let listening = true;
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
        if (listening && !receivedStatus) setLiveConnected(connected);
      })
      .catch(() => {});
    return () => {
      listening = false;
      unsubscribe();
      clearBufferedCanvasActivity();
    };
  }, [active, reload, accountId]);

  useEffect(() => {
    if (!active) return;
    let visible = true;
    const requests = revision.current;
    const permissionRequests = topologyRevision;
    void Promise.resolve().then(() => {
      if (visible) void reload();
    });
    const onFocus = () => void reload();
    const timer = window.setInterval(() => {
      if (!document.hidden) void reloadTopology();
    }, 15_000);
    window.addEventListener("focus", onFocus);
    return () => {
      visible = false;
      ++requests.request;
      ++permissionRequests.current;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [active, reload, reloadTopology]);

  useEffect(() => {
    if (!active || (!pending && (!hasLinkedAccount || liveConnected))) return;
    let polling = true;
    let checking = false;
    const poll = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        if (pending) {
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
      pending || hasRunningSync ? 2000 : 5000,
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
    active,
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

export function updatePhoneLink(input: {number: string} | {code: string}) {
  return request("POST", "/agent/phone", input);
}

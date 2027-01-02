import { meetingFixturePort } from "./meetings";
import App from "@/app";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { OriginalMonth } from "./original-month";
import { SpanPanel } from "@/components/span-panel";
import { purchaseSpan } from "./fixtures";
import { HomeShell } from "@/components/home-shell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { installPlatform, type LiveEvent, type Platform } from "@/platform";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import type { CoreAccount } from "@/components/setup/core-connector-accounts";
import type {
  ModuleDefinition,
  ModuleFunction,
  Topology,
} from "@/components/setup/setup-model";
import { entries, groups, spending, stamp, purchaseEvidence } from "./fixtures";
import "@/index.css";
import "./screenshots.css";
import { decorateScreenshot } from "./presentation";
if (!import.meta.env.DEV)
  throw new Error("Screenshot fixtures are development only");
// Isolate all native, network, and cache calls from personal account data.
const internals = {
  invoke: async (cmd: string) =>
    cmd === "list_microphones" ? ["Built-in microphone", "USB microphone"] :
    cmd === "plugin:app|version" ? "1.2.3-rc.4" :
    new URLSearchParams(location.search).get("screen") === "verification" &&
    cmd === "get_auth_state"
      ? {
          signed_in: true,
          user_id: "fixture-user",
          email: "alex.morgan@example.com",
          user_name: "Alex Morgan",
          avatar_url: null,
          bridge_url: "",
          api_url: "",
          has_phone: false,
          requires_phone: false,
          phone_verified: false,
        }
      : cmd === "call_status"
        ? {
            state: "idle",
            active: false,
            mic_level: 0,
            is_speaking: false,
            is_vox_speaking: false,
          }
        : cmd === "get_native_location"
          ? { lat: 37.4143, lng: -122.0775 }
          : cmd.includes("listen")
            ? 1
            : null,
  transformCallback: () => 1,
  unregisterCallback: () => {},
};
Object.assign(window, {
  __TAURI_INTERNALS__: internals,
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
});
const originalFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = String(input);
  if (url.includes("ipapi.co"))
    return Promise.resolve(
      new Response(
        JSON.stringify({
          latitude: 37.4143,
          longitude: -122.0775,
          city: "Computer History Museum",
        }),
      ),
    );
  if (url.includes("nominatim"))
    return Promise.resolve(
      new Response(
        JSON.stringify({
          address: { city: "Computer History Museum · Mountain View" },
        }),
      ),
    );
  return originalFetch(input, init);
};
localStorage.setItem(
  "vox-map-pos",
  JSON.stringify({ lat: 37.4143, lng: -122.0775 }),
);
const connectors = [
  { id: "gmail", name: "Gmail", description: "Messages and dates" },
  {
    id: "google_calendar",
    name: "Google Calendar",
    description: "Calendar events",
  },
  { id: "spotify", name: "Spotify", description: "Listening history" },
  { id: "playstation", name: "PlayStation", description: "Games and playtime" },
  { id: "steam", name: "Steam", description: "Games and observed playtime" },
  { id: "youtube", name: "YouTube", description: "Imported watch history" },
  {
    id: "github",
    name: "GitHub",
    description: "Your merged and closed pull requests",
  },
  { id: "devrev", name: "DevRev", description: "Assigned work" },
  { id: "strava", name: "Strava", description: "Imported workouts" },
];
let spotifyContract = {
  orchestrator: ["get_songs_played"],
  sync_to_database: true,
};
const connectorFunctions: Record<string, ModuleFunction[]> = {
  spotify: [
    {
      id: "get_songs_played",
      label: "Get songs",
      icon: "list-music",
      model_access: "display_selected_account",
      operation: "read",
      purpose: "Read songs played in a date range.",
    },
    {
      id: "sync_songs_played",
      label: "Sync songs",
      icon: "music",
      operation: "sync",
      purpose:
        "Fetch recent plays and save them in Spotify’s Songs played table.",
    },
    {
      id: "emit_songs_played_event",
      label: "Emit songs played event",
      icon: "radio",
      operation: "emit",
      event_export: "activity",
      purpose:
        "Publish a committed change to Songs played for linked subscribers.",
    },
  ],
  github: [
    {
      id: "format_repository_activity",
      label: "Format repository activity",
      icon: "git-commit-horizontal",
      operation: "project",
      export_id: "activity",
      model_access: "selected_account",
      purpose: "Format repository activity for Timeline.",
    },
  ],
};
const moduleFixture = {
  available: true,
  setup: null,
  resources: [],
  exports: [],
  inputs: [],
  slots: [],
};
const modules: ModuleDefinition[] = [
  {
    ...moduleFixture,
    id: "agent",
    label: "Vox Agent",
    kind: "core",
    description: "Agent",
    setup: { kind: "chat" },
  },
  {
    ...moduleFixture,
    id: "agent_identity",
    label: "Agent Identity",
    kind: "core",
    description: "Choose the agent name, persona, and speaking voice",
  },
  {
    ...moduleFixture,
    id: "orchestrator",
    label: "Orchestrator",
    kind: "core",
    description: "Tools",
    capabilities: [
      {
        id: "get_utc_time",
        label: "UTC time",
        icon: "clock",
        purpose: "Read the current time in UTC from Vox Core.",
      },
    ],
  },
  {
    ...moduleFixture,
    id: "model",
    label: "Model",
    kind: "core",
    description: "Model completions",
  },
  {
    ...moduleFixture,
    id: "database",
    label: "Database",
    kind: "core",
    description: "Storage",
  },
  {
    ...moduleFixture,
    id: "timeline",
    label: "Timeline",
    kind: "module",
    description: "Dated entries",
    inputs: [
      {
        id: "activity",
        schema: "vox.activity.v1",
        purpose: "Receive linked activity.",
      },
    ],
    capabilities: [
      {
        id: "create_timeline_entry",
        label: "Create timeline entry",
        icon: "calendar-plus",
        purpose: "Save a new Timeline entry.",
        operation: "create",
      },
      {
        id: "update_timeline_entry",
        label: "Update timeline entry",
        icon: "pencil",
        purpose: "Edit a Timeline entry.",
        operation: "update",
      },
      {
        id: "fetch_timeline_entries",
        label: "Fetch timeline entries",
        icon: "calendar-search",
        purpose: "Fetch by time range and optional source.",
        operation: "read",
      },
    ],
    exports: [
      {
        id: "entries",
        resource: "events",
        fields: ["title", "occurred_at"],
        purpose: "Show shared Timeline entries.",
      },
    ],
  },
  ...connectors.map(({ id, name, description }) => ({
    ...moduleFixture,
    id,
    label: name,
    description,
    kind: "connector" as const,
    setup:
      id === "github"
        ? {
            kind: "credential" as const,
            field: "pat",
            label: "GitHub personal access token",
            addons: ["repositories"],
          }
        : null,
    capabilities: connectorFunctions[id],
    resources:
      id === "spotify"
        ? [
            {
              name: "playback",
              label: "Songs played",
              icon: "database",
              fields: {
                played_at: { type: "instant" },
                title: { type: "text" },
              },
            },
          ]
        : [],
    exports:
      id === "gmail"
        ? []
        : [
            {
              id: "activity",
              schema: "vox.activity.v1",
              resource: id === "spotify" ? "playback" : "activity",
              fields: ["title"],
              purpose: "Show selected activity in the user’s Timeline.",
            },
          ],
  })),
];
const unlinked = ["gmail", "steam", "youtube"];
const accounts: CoreAccount[] = connectors
  .filter(({ id }) => !unlinked.includes(id))
  .map(({ id }) => ({
    instance_id: `demo-${id}`,
    provider: id,
    account_id: "fixture-user",
    display_name: "alex.morgan@example.com",
    sync_state: "succeeded",
    sync_error: null,
    last_attempt_at: stamp,
    last_synced_at: stamp,
    sync_counts: { fetched: 4, changed: 4, skipped: 0 },
  }));
const topology: Topology = {
  coverage: "partial",
  modules,
  edges: [
    {
      id: "agent-agent_identity",
      from: "agent",
      to: "agent_identity",
      kind: "invocation",
      operations: ["invoke"],
      purpose: "Load the agent identity for this conversation",
      resource: null,
      instance_id: null,
    },
    {
      id: "agent-orchestrator",
      from: "agent",
      to: "orchestrator",
      kind: "invocation",
      operations: ["invoke"],
      purpose: "Dispatch registered agent tools",
      resource: null,
      instance_id: null,
    },
    ...Object.keys(connectorFunctions).map((provider) => ({
      id: `orchestrator-functions-${provider}`,
      from: "orchestrator",
      to: provider,
      kind: "invocation",
      operations: ["invoke"],
      purpose: "Route registered connector functions",
      resource: null,
      instance_id: null,
    })),
    {
      id: "timeline-database",
      from: "timeline",
      to: "database",
      kind: "storage",
      operations: ["read", "write", "delete"],
      purpose: "Store and manage Timeline entries",
      resource: "events",
      instance_id: "demo-timeline",
    },
    {
      id: "spotify-timeline",
      from: "timeline",
      to: "spotify",
      kind: "source_read",
      operations: ["read"],
      purpose: "Read the linked Spotify account for Timeline",
      resource: "playback",
      instance_id: "demo-spotify",
    },
    {
      id: "spotify-timeline:event",
      from: "spotify",
      to: "timeline",
      kind: "event_delivery",
      operations: ["publish"],
      purpose: "Deliver committed changes to Songs played",
      resource: "playback",
      instance_id: "demo-spotify",
      source_capability: "emit_songs_played_event",
    },
    {
      id: "storage:demo-spotify:playback:sync",
      from: "spotify",
      to: "database",
      kind: "sync_storage",
      operations: ["write"],
      purpose: "Write synchronized records to owned storage",
      resource: "playback",
      instance_id: "demo-spotify",
      source_capability: "sync_songs_played",
    },
    ...accounts.map(({ instance_id, provider }) => ({
      id: `storage:${instance_id}:${provider === "spotify" ? "playback" : "activity"}`,
      from: provider,
      to: "database",
      kind: "storage",
      operations: ["read", "write"],
      purpose: "Store and retrieve imported activity",
      resource: provider === "spotify" ? "playback" : "activity",
      instance_id,
    })),
  ],
};
const page = new URLSearchParams(location.search).get("screen") ?? "home";
let autoRecordMeetings = true;
let skipNextMeeting = false;
let failRecordingLoad = new URLSearchParams(location.search).has("failRecordingLoad");
let autoRecordSources: import("@/features/meetings/types").AutoRecordingSource[] =
  ["zoom", "slack", "browser"];
let phoneLink = {
  verified: (page === "settings" ? "0123" : null) as string | null,
  pending: null as string | null,
};
let agentIdentity = {
  name: "Adam",
  persona: "mature_man",
  voice: "aai-buford",
};
const liveListeners = new Set<(event: LiveEvent) => void>();
window.addEventListener("fixture-live", (event) => {
  liveListeners.forEach((listener) => listener((event as CustomEvent).detail));
});
const mock: Platform = {
  meetings: {
    ...meetingFixturePort,
    autoRecording: {
      get: async () => {
        if (failRecordingLoad) {
          failRecordingLoad = false;
          throw new Error("Recording preferences unavailable");
        }
        return {
          enabled: autoRecordMeetings,
          supported: true,
          sources: autoRecordSources,
          skip_next: skipNextMeeting,
        };
      },
      skipNext: async (skip) => {
        skipNextMeeting = skip;
      },
      set: async (enabled, sources) => {
        if (!enabled) skipNextMeeting = false;
        autoRecordMeetings = enabled;
        if (sources) autoRecordSources = sources;
      },
    },
  },
  cache: {
    read: async () => null,
    write: async () => {},
    clear: async () => {},
  },
  live: {
    canvasConnected: async () => true,
    subscribe: (listener) => {
      liveListeners.add(listener);
      return () => {
        liveListeners.delete(listener);
      };
    },
  },
  http: {
    request: async (req) => {
      const { path, body } = req;
      const b = (body ?? {}) as Record<string, unknown>;
      if (path.startsWith("/v1/connector-accounts/kram/")) {
        const key = "fixture.actions";
        const actions = JSON.parse(sessionStorage.getItem(key) ?? "[]") as {
          id: string;
          last_at?: unknown;
        }[];
        if (path.endsWith("/actions")) {
          if (b.add) actions.push(b.add as { id: string });
          const visible = actions.filter((item) => item.id !== b.hide);
          sessionStorage.setItem(key, JSON.stringify(visible));
          return { actions: visible } as never;
        }
        const item = actions.find((a) => a.id === b.action_id);
        if (item) item.last_at = b.occurred_at;
        sessionStorage.setItem(key, JSON.stringify(actions));
        window.dispatchEvent(new CustomEvent("fixture-kram", { detail: b }));
        return { ok: true } as never;
      }
      if (path === "/v1/connector-accounts/home/widgets") {
        window.dispatchEvent(new CustomEvent("widget-request", { detail: b }));
        if (b.spending && location.search.includes("hold-spending")) {
          await new Promise<void>((resolve) =>
            window.addEventListener("release-spending", () => resolve(), { once: true }),
          );
        }
        if (b.meetings && location.search.includes("fail-meetings")) {
          throw new Error("Meeting time unavailable");
        }
        return {
          as_of: new Date().toISOString(),
          spending_minor: b.spending && !location.search.includes("empty") ? 156050 : null,
          currency: "INR",
          meeting_seconds: b.meetings ? 5040 : null,
          spending_error: false,
          meetings_error: false,
        } as never;
      }
      if (path === "/v1/connector-accounts/agent/identity") {
        if (req.method === "POST") agentIdentity = { ...agentIdentity, ...b };
        return agentIdentity as never;
      }
      if (path === "/v1/connector-accounts/agent/phone") {
        if (req.method === "POST" && typeof b.number === "string") {
          phoneLink = { ...phoneLink, pending: b.number.slice(-4) };
        } else if (req.method === "POST" && b.code === "123456") {
          phoneLink = { verified: phoneLink.pending, pending: null };
        } else if (req.method === "POST") {
          throw new Error("Invalid fixture code");
        }
        return phoneLink as never;
      }

      if (path.endsWith("/timeline/groups")) return groups as never;
      if (path.endsWith("/timeline/event-types")) return [] as never;
      if (path.endsWith("/timeline/events/days")) {
        window.dispatchEvent(new Event("timeline-days"));
        const days = [];
        for (
          let d = new Date(String(b.start_at));
          d < new Date(String(b.end_at));
          d.setDate(d.getDate() + 1)
        ) {
          const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          days.push({
            day,
            count: 6 + (d.getDate() % 7),
            rev: "demo",
            categories: groups
              .slice(0, 3 + (d.getDate() % 4))
              .map((g) => ({ category: g.value, count: 2 })),
          });
        }
        return { revision: 1, days } as never;
      }
      if (path.endsWith("/timeline/events/query")) {
        window.dispatchEvent(new Event("timeline-query"));
        const start = new Date(String(b.start_at));
        const day = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
        return {
          events: b.spending_only
            ? spending
            : entries(day)
                .map((entry) =>
                  entry.event.title.includes("Sony")
                    ? {
                        ...entry,
                        evidence: [...entry.evidence, purchaseEvidence],
                      }
                    : entry,
                )
                .filter(
                  (e) => !b.group_value || e.event.group_id === b.group_value,
                ),
          next_cursor: null,
        } as never;
      }
      if (path === "/v1/connector-accounts/spotify/contract") {
        spotifyContract = b as typeof spotifyContract;
        return undefined as never;
      }
      if (
        path === "/v1/connector-accounts/topology" ||
        path === "/v1/connector-accounts/snapshot"
      ) {
        const currentTopology = {
          ...topology,
          modules: topology.modules.map((module) =>
            module.id === "spotify"
              ? { ...module, contract: spotifyContract }
              : module,
          ),
          edges: topology.edges.filter((edge) => {
            if (edge.kind === "sync_storage")
              return spotifyContract.sync_to_database;
            return (
              edge.from !== "orchestrator" ||
              edge.to !== "spotify" ||
              spotifyContract.orchestrator.length > 0
            );
          }),
        };
        if (path.endsWith("/snapshot")) {
          const module_links = await mock.http.request({
            method: "GET",
            path: "/v1/connector-accounts/module-links",
          });
          return { accounts, topology: currentTopology, module_links } as never;
        }
        return currentTopology as never;
      }
      if (path.startsWith("/v1/connector-accounts/blueprints")) {
        // Browser test backing for the account-scoped library. Never used in the app.
        if (sessionStorage.getItem("fixture.offline")) throw Error("Offline");
        const key = "fixture.blueprints";
        const rows = JSON.parse(sessionStorage.getItem(key) ?? "[]") as {
          id: string;
          revision: number;
          updated: string;
          document: { drawing: { title: string } };
        }[];
        if (req.method === "DELETE") {
          const row = rows.find((r) => path.endsWith("/" + r.id));
          if (!row) throw Error("404");
          if (Number(req.query?.revision) !== row.revision) throw Error("409");
          sessionStorage.setItem(
            key,
            JSON.stringify(rows.filter((r) => r !== row)),
          );
          return { deleted: row.id } as never;
        }
        if (req.method === "POST") {
          const id = String(b.id ?? crypto.randomUUID());
          const index = rows.findIndex((row) => row.id === id);
          const revision = Number(b.revision) + 1;
          if ((rows[index]?.revision ?? 0) !== b.revision) throw Error("409");
          const row = {
            id,
            revision,
            updated: new Date().toISOString(),
            document: b.document as (typeof rows)[number]["document"],
          };
          if (index < 0) rows.push(row);
          else rows[index] = row;
          sessionStorage.setItem(key, JSON.stringify(rows));
          return { id, revision } as never;
        }
        if (path.endsWith("/blueprints"))
          return {
            sheets: rows.map((r) => ({
              id: r.id,
              updated: r.updated,
              revision: r.revision,
              title: r.document.drawing.title,
            })),
          } as never;
        const row = rows.find((row) => path.endsWith("/" + row.id));
        if (!row) throw Error("404");
        const { resume, ...document } = row.document as typeof row.document & { resume?: unknown };
        return { ...row, document, resume } as never;
      }
      if (path === "/v1/connector-accounts/agent/blueprint") {
        const draft = b.blueprint as {
          token: string;
          review?: string;
          total: number;
        };
        if (draft.review) {
          const correct = b.message === "x²/2 + C";
          const explanation = correct
            ? "Differentiating your answer gives x."
            : "The derivative of x² is 2x. Divide by two to get x.";
          return {
            reply: explanation,
            blueprint: { token: draft.token, operations: [] },
            review: {
              correct,
              explanation,
              ...(correct ? {} : { correction: "x²/2 + C" }),
            },
          } as never;
        }
        if (String(b.message).toLowerCase().includes("quiz"))
          return {
            reply: "Try this integral on the sheet.",
            blueprint: {
              token: draft.token,
              operations: [
                { kind: "title", label: "Integration practice" },
                {
                  kind: "add",
                  id: "question" + draft.total,
                  question: true,
                  label: "Find the antiderivative",
                  math: "\\int x\\,dx",
                  note: "Write the general solution, including the constant.",
                },
              ],
            },
          } as never;
        if (b.message === "Show a long engine sheet")
          return {
            reply: "Here is the cycle.",
            blueprint: {
              token: draft.token,
              operations: [{ kind: "sheet", topic: "engine", count: 2048 }],
            },
          } as never;
        return {
          reply: "Here’s a sample plan.",
          blueprint: {
            token: draft.token,
            operations: [
              { kind: "add", id: "story", label: "Write the story" },
              { kind: "add", id: "release", label: "Publish 🚀" },
              { kind: "connect", from: "story", to: "release" },
            ],
          },
        } as never;
      }
      if (path === "/v1/connector-accounts/agent/chat") {
        const sharedGithub = b.activity_source === "demo-github";
        const sharedSpotify = b.activity_source === "demo-spotify";
        liveListeners.forEach((listener) =>
          listener({ type: "agent_trace", phase: "discover" }),
        );
        await new Promise((resolve) => setTimeout(resolve, 650));
        liveListeners.forEach((listener) =>
          listener({
            type: "agent_trace",
            phase: "invoke",
            module: sharedSpotify
              ? "spotify"
              : sharedGithub
                ? "github"
                : "orchestrator",
            capability: sharedSpotify
              ? "get_songs_played"
              : sharedGithub
                ? "format_repository_activity"
                : "get_utc_time",
          }),
        );
        return {
          reply: sharedSpotify
            ? "Songs played in that range\n\nExample song — Example artist · 2026-12-07 09:00 UTC"
            : sharedGithub
              ? "One recent commit updated the canvas."
              : `It’s ${new Date().toISOString()} UTC.`,
        } as never;
      }
      const named = path.match(
        /^\/v1\/connector-accounts\/([^/]+)\/functions\/([^/]+)$/,
      );
      if (named) {
        liveListeners.forEach((listener) =>
          listener({
            type: "agent_trace",
            phase: "invoke",
            module: named[1],
            capability: named[2],
            from_agent: false,
          }),
        );
        if (named[1] === "spotify" && named[2] === "sync_songs_played") {
          window.setTimeout(() => {
            for (const listener of liveListeners) {
              listener({
                type: "canvas_activity",
                id: crypto.randomUUID(),
                edge_id: "storage:demo-spotify:playback",
                instance_id: "demo-spotify",
                from: "spotify",
                to: "database",
                operation: "storage.write",
                count: 3,
              });
              const event = {
                type: "connector_event",
                module: "spotify",
                capability: "emit_songs_played_event",
              };
              listener({ ...event, listener: null });
              listener({ ...event, listener: "timeline" });
            }
          }, 800);
          return { accepted: true } as never;
        }
        return {
          records: [{ title: "Sample activity", occurred_at: stamp }],
          next_cursor: null,
        } as never;
      }
      if (path === "/v1/connector-accounts") return { accounts } as never;
      if (path === "/v1/connector-accounts/module-links")
        return {
          links: [
            {
              id: "spotify-timeline",
              source: {
                module: "spotify",
                instance_id: "demo-spotify",
                export: "activity",
              },
              target_module: "timeline",
              input: "activity",
            },
          ],
        } as never;
      return [] as never;
    },
  },
};
installPlatform(mock);
if (page === "apps" || page === "setup") {
  const key = "vox.setup.v1:fixture-user";
  if (localStorage.getItem(key) === null)
    localStorage.setItem(key, JSON.stringify(unlinked));
}
const tabs = {
  blueprint: "blueprint",
  home: "agent",
  meetings: "meetings",
  day: "timeline",
  month: "timeline",
  detail: "timeline",
  filter: "timeline",
  apps: "connections",
  setup: "connections",
} as const;
desktopStore.patch({
  page: tabs[page as keyof typeof tabs] ?? "agent",
  timezone:
    page === "briefing"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "America/Los_Angeles",
  timeline:
    page === "filter"
      ? {
          startAt: "2026-10-06T00:00:00-07:00",
          endAt: "2026-10-13T00:00:00-07:00",
          timezone: "America/Los_Angeles",
          spendingOnly: true,
          merchant: null,
          category: null,
        }
      : null,
});
export default function Capture() {
  const context = useDesktopContext();
  const [inCall, setInCall] = useState(page === "voice");
  const [selectedSpan, setSelectedSpan] = useState<
    import("@/features/spans/types").Span | null
  >(page === "detail" ? purchaseSpan : null);
  useEffect(() => {
    document.body.dataset.screen = page;
    return decorateScreenshot(page);
  }, []);
  if (page === "verification") return <App showWorkspaceFeatures />;
  return (
    <>
      <HomeShell
        activeTab={page === "settings" ? "settings" : context.page}
        showWorkspaceFeatures={!["home", "apps", "setup"].includes(page)}
        onTabChange={(tab) => {
          if (tab !== "settings") desktopStore.navigate(tab);
        }}
        accountId="fixture-user"
        accountLabel="alex.morgan@example.com"
        usesSupabase={page === "settings"}
        userName="Alex Morgan"
        avatarUrl={null}
        onSignOut={() => {}}
        isActive={inCall}
        voxSpeaking={inCall}
        micLevel={0}
        callState={inCall ? "active" : "idle"}
        callError=""
        onToggleCall={() => setInCall((active) => !active)}
        collections={[]}
      />
      {page === "month" && <OriginalMonth onSelectSpan={setSelectedSpan} />}
      <SpanPanel
        span={selectedSpan}
        collections={[]}
        onClose={() => setSelectedSpan(null)}
        onSaved={() => {}}
      />
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    <Capture />
  </TooltipProvider>,
);

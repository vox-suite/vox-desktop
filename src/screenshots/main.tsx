import { meetingFixturePort } from "./meetings";
import App from "@/app";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { OriginalMonth } from "./original-month";
import { SpanPanel } from "@/components/span-panel";
import { purchaseSpan } from "./fixtures";
import { HomeShell } from "@/components/home-shell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { installPlatform, type Platform } from "@/platform";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import { desktopStore } from "@/features/desktop-control/store";
import type { CoreAccount } from "@/components/setup/core-connector-accounts";
import type {
  ModuleDefinition,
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
];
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
    id: "orchestrator",
    label: "Orchestrator",
    kind: "core",
    description: "Tools",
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
    description: "Activity",
  },
  ...connectors.map(({ id, name, description }) => ({
    ...moduleFixture,
    id,
    label: name,
    description,
    kind: "connector" as const,
  })),
];
const accounts: CoreAccount[] = connectors.map(({ id }) => ({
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
  edges: accounts.map(({ instance_id, provider }) => ({
    id: `storage:${instance_id}:activity`,
    from: provider,
    to: "database",
    kind: "storage",
    operations: ["read", "write"],
    purpose: "Store and retrieve imported activity",
    resource: "activity",
    instance_id,
  })),
};
const page = new URLSearchParams(location.search).get("screen") ?? "home";
let autoRecordMeetings = true;
let phoneLink = {
  verified: (page === "settings" ? "0123" : null) as string | null,
  pending: null as string | null,
};
let agentIdentity = {
  name: "Adam",
  persona: "mature_man",
  voice: "aai-buford",
};
const mock: Platform = {
  meetings: {
    ...meetingFixturePort,
    autoRecording: {
      get: async () => ({ enabled: autoRecordMeetings, supported: true }),
      set: async (enabled) => {
        autoRecordMeetings = enabled;
      },
    },
  },
  cache: {
    read: async () => null,
    write: async () => {},
    clear: async () => {},
  },
  live: { subscribe: () => () => {} },
  http: {
    request: async (req) => {
      const { path, body } = req;
      const b = (body ?? {}) as Record<string, unknown>;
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
      if (path === "/v1/connector-accounts/snapshot")
        return { accounts, topology, module_links: { links: [] } } as never;
      if (path === "/v1/connector-accounts/topology") return topology as never;
      if (path === "/v1/connector-accounts") return { accounts } as never;
      if (path === "/v1/connector-accounts/module-links")
        return { links: [] } as never;
      return [] as never;
    },
  },
};
installPlatform(mock);
const tabs = {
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
  timezone: "America/Los_Angeles",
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
        isActive={false}
        voxSpeaking={false}
        micLevel={0}
        callState="idle"
        callError=""
        onToggleCall={() => {}}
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

import type { Edge, Node, XYPosition } from "@xyflow/react";

export const providers = [
  "spotify",
  "playstation",
  "google_calendar",
  "gmail",
  "devrev",
  "github",
  "steam",
  "youtube",
  "strava",
] as const;
export const oauthProviders = [
  "spotify",
  "google_calendar",
  "gmail",
  "steam",
] as const;
export type OAuthProvider = (typeof oauthProviders)[number];

export function isOAuthProvider(provider: unknown): provider is OAuthProvider {
  return oauthProviders.some((kind) => kind === provider);
}

export function isProvider(kind: string): kind is ProviderKind {
  return providers.some((provider) => provider === kind);
}
export const views = ["timeline", "pulse"] as const;
export type ProviderKind = (typeof providers)[number];
export type ViewKind = (typeof views)[number];
export type AddableKind = ProviderKind | ViewKind;
export type NodeKind = "agent" | "orchestrator" | "database" | AddableKind;
export const builtInKinds = ["agent", "orchestrator", "database"] as const;
export const agentDialRadius = 162;
const agentSize = 112;
const tileWidth = 154;
const tileHeight = 50;
const rowStep = 66;
const bankStep = 240;
const coreX = agentDialRadius + tileWidth / 2 + 48;
export const nodeFamily = {
  agent: "core",
  orchestrator: "core",
  database: "core",
  spotify: "app",
  playstation: "app",
  google_calendar: "app",
  gmail: "app",
  devrev: "app",
  github: "app",
  steam: "app",
  youtube: "app",
  strava: "app",
  timeline: "module",
  pulse: "module",
} as const satisfies Record<NodeKind, "core" | "app" | "module">;

export type SetupNode = Node<
  {
    kind: NodeKind;
    parents: NodeKind[];
    status?: "linked" | "unlinked" | "syncing" | "failed" | "unavailable";
  },
  "setup"
>;
export type WireKind = "storage" | "invocation";
export const operationLabels = {
  read: "Read",
  write: "Write",
  delete: "Delete",
  invoke: "Invoke",
} as const;
export type Operation = keyof typeof operationLabels;
export const operations = Object.keys(operationLabels) as Operation[];

export type PermissionEdge = {
  id: string;
  from: NodeKind;
  to: NodeKind;
  kind: WireKind;
  operations: Operation[];
  purpose: string;
  resource: string | null;
  instance_id: string | null;
};

export type Topology = {
  coverage: "partial" | "complete";
  edges: PermissionEdge[];
};

type ServerEdge = Omit<PermissionEdge, "from" | "to" | "kind" | "operations"> & {
  from: string;
  to: string;
  kind: string;
  operations: string[];
};

export type SetupEdge = Edge<{
  from: NodeKind;
  to: NodeKind;
  kind: WireKind;
  operations: Operation[];
  rules: PermissionEdge[];
  bypassY?: number;
}>;

function isNodeKind(value: unknown): value is NodeKind {
  return typeof value === "string" && Object.hasOwn(nodeFamily, value);
}

function isServerEdge(value: unknown): value is ServerEdge {
  if (!value || typeof value !== "object") return false;
  const edge = value as Record<string, unknown>;
  return (
    typeof edge.id === "string" && Boolean(edge.id) &&
    typeof edge.from === "string" && Boolean(edge.from) &&
    typeof edge.to === "string" && Boolean(edge.to) &&
    typeof edge.kind === "string" && Boolean(edge.kind) &&
    Array.isArray(edge.operations) && edge.operations.length > 0 &&
    edge.operations.every((operation: unknown) =>
      typeof operation === "string" && Boolean(operation),
    ) &&
    typeof edge.purpose === "string" && Boolean(edge.purpose.trim()) &&
    (edge.resource === null || typeof edge.resource === "string") &&
    (edge.instance_id === null || typeof edge.instance_id === "string")
  );
}

export function parseTopology(value: unknown): Topology {
  const topology = value as { coverage?: unknown; edges?: unknown } | null;
  if ((topology?.coverage !== "partial" && topology?.coverage !== "complete") ||
    !Array.isArray(topology.edges) || !topology.edges.every(isServerEdge) ||
    new Set(topology.edges.map(({ id }) => id)).size !== topology.edges.length
  ) {
    throw new Error("Invalid Connections topology response");
  }
  const edges: PermissionEdge[] = [];
  let coverage: Topology["coverage"] = topology.coverage;
  for (const edge of topology.edges) {
    const { from, to, kind } = edge;
    const recognized = operations.filter((operation) => edge.operations.includes(operation));
    if (!isNodeKind(from) || !isNodeKind(to) ||
      (kind !== "storage" && kind !== "invocation") || !recognized.length
    ) {
      coverage = "partial";
      continue;
    }
    if (recognized.length !== edge.operations.length) coverage = "partial";
    edges.push({ ...edge, from, to, kind, operations: recognized });
  }
  return { coverage, edges };
}

export function portSide(kind: NodeKind) {
  return nodeFamily[kind] === "core" ? "right" : "left";
}

export const moduleInfo = {
  agent: {
    title: "Vox Agent",
    subtitle: "Assistant",
    detail: "Sends authorized tool calls through the Orchestrator.",
  },
  orchestrator: {
    title: "Orchestrator",
    subtitle: "Tool routing",
    detail: "Dispatches tools within the permissions granted to the Agent.",
  },
  database: {
    title: "Database",
    subtitle: "Supabase Postgres",
    detail: "Stores the typed records owned by each module.",
  },
  spotify: {
    title: "Spotify",
    subtitle: "Listening history",
    detail:
      "Recent plays with a track title, artists, and a playback timestamp.",
  },
  playstation: {
    title: "PlayStation",
    subtitle: "Console activity",
    detail:
      "Per-title playtime, play count, and the first and last played times when reported.",
  },
  google_calendar: {
    title: "Google Calendar",
    subtitle: "Calendar events",
    detail:
      "Sync event titles, timing, status, and location from your primary calendar.",
  },
  gmail: {
    title: "Gmail",
    subtitle: "Message metadata",
    detail: "Sync recent subjects, sender, timestamps, and labels.",
  },
  devrev: {
    title: "DevRev",
    subtitle: "Assigned work",
    detail:
      "Sync identifiers, work types, and timestamps for items assigned to you.",
  },
  github: {
    title: "GitHub",
    subtitle: "Commits and pull requests",
    detail:
      "Backfill your activity in selected repositories, with commit and PR titles and lines added or removed.",
  },
  steam: {
    title: "Steam",
    subtitle: "Games and playtime",
    detail:
      "Sync game playtime and last played dates from your public Steam Game details.",
  },
  youtube: {
    title: "YouTube",
    subtitle: "Watch history",
    detail: "Import videos and their watch dates from Google Takeout.",
  },
  strava: {
    title: "Strava",
    subtitle: "Workouts",
    detail: "Import workouts, times, and distances from your Strava archive.",
  },
  timeline: {
    title: "Timeline",
    subtitle: "Activity entries",
    detail: "Maps connector records to dated entries.",
  },
  pulse: {
    title: "Pulse",
    subtitle: "Metrics over time",
    detail: "Maps connector records to measured values.",
  },
} satisfies Record<
  NodeKind,
  { title: string; subtitle: string; detail: string }
>;

export const sourceFields = {
  spotify: {
    resource: "playback",
    dates: ["played_at"],
    numbers: ["track_duration_ms"],
    outputs: ["title", "played_at", "artists", "album", "track_duration_ms"],
  },
  playstation: {
    resource: "games",
    dates: ["last_played_at", "first_played_at"],
    numbers: ["play_duration_seconds", "play_count"],
    outputs: [
      "title",
      "last_played_at",
      "first_played_at",
      "play_duration_seconds",
      "play_count",
    ],
  },
  google_calendar: {
    resource: "events",
    dates: ["start_at", "end_at"],
    numbers: [] as string[],
    outputs: ["title", "start_at", "end_at", "status"],
  },
  gmail: {
    resource: "messages",
    dates: ["received_at"],
    numbers: [] as string[],
    outputs: ["title", "received_at", "sender", "labels"],
  },
  devrev: {
    resource: "assigned_work",
    dates: ["modified_at", "created_at"],
    numbers: [] as string[],
    outputs: ["title", "modified_at", "created_at", "kind"],
  },
  github: {
    resource: "activity",
    dates: ["occurred_at"],
    numbers: ["additions", "deletions"],
    outputs: [
      "title",
      "occurred_at",
      "kind",
      "repository",
      "additions",
      "deletions",
    ],
  },
  steam: {
    resource: "games",
    dates: ["last_played_at"],
    numbers: ["play_duration_seconds", "recent_play_duration_seconds"],
    outputs: [
      "title",
      "last_played_at",
      "play_duration_seconds",
      "recent_play_duration_seconds",
    ],
  },
  youtube: {
    resource: "watch_history",
    dates: ["watched_at"],
    numbers: [] as string[],
    outputs: ["title", "watched_at", "youtube_url"],
  },
  strava: {
    resource: "activities",
    dates: ["started_at"],
    numbers: ["distance_m", "moving_time_s", "elapsed_time_s"],
    outputs: [
      "title",
      "started_at",
      "kind",
      "distance_m",
      "moving_time_s",
      "elapsed_time_s",
    ],
  },
} satisfies Record<
  ProviderKind,
  { resource: string; dates: string[]; numbers: string[]; outputs: string[] }
>;

export const fieldNames: Record<string, string> = {
  title: "Title",
  played_at: "Played at",
  artists: "Artists",
  album: "Album",
  track_duration_ms: "Track length (ms)",
  first_played_at: "First played at",
  last_played_at: "Last played at",
  play_duration_seconds: "Total playtime (seconds)",
  play_count: "Play count",
  count: "Count records",
  start_at: "Starts at",
  end_at: "Ends at",
  received_at: "Received at",
  modified_at: "Modified at",
  created_at: "Created at",
  occurred_at: "Occurred at",
  watched_at: "Watched at",
  started_at: "Started at",
  additions: "Lines added",
  deletions: "Lines removed",
  recent_play_duration_seconds: "Recent playtime (seconds)",
  distance_m: "Distance (meters)",
  moving_time_s: "Moving time (seconds)",
  elapsed_time_s: "Elapsed time (seconds)",
};

export type Recipe = {
  id: string;
  name: string;
  provider: ProviderKind;
  destination: ViewKind;
  timestamp: string;
  value: string;
};

function makeNode(
  kind: NodeKind,
  position: XYPosition,
  parents: NodeKind[] = [],
): SetupNode {
  return {
    id: kind,
    type: "setup",
    position,
    origin: [0.5, 0.5],
    data: { kind, parents },
    ariaLabel: moduleInfo[kind].title,
    width: kind === "agent" ? agentSize : tileWidth,
    height: kind === "agent" ? agentSize : tileHeight,
    deletable: false,
  };
}

export function layoutNodes(
  modules: AddableKind[],
  permissions: readonly PermissionEdge[],
): SetupNode[] {
  const connectors = providers.filter((kind) => modules.includes(kind));
  const destinations = views.filter((kind) => modules.includes(kind));
  const bankY = (index: number, count: number) =>
    (index - (count - 1) / 2) * rowStep;

  return [
    makeNode("agent", { x: 0, y: 0 }),
    makeNode("orchestrator", { x: coreX, y: -rowStep / 2 }),
    makeNode("database", { x: coreX, y: rowStep / 2 }),
    ...connectors.map((kind, index) =>
      makeNode(kind, {
        x: coreX + bankStep,
        y: bankY(index, connectors.length),
      }),
    ),
    ...destinations.map((kind, index) =>
      makeNode(
        kind,
        { x: coreX + bankStep * 2, y: bankY(index, destinations.length) },
        [...new Set(permissions.filter(({ to }) => to === kind).map(({ from }) => from))],
      ),
    ),
  ];
}

export function graphEdges(
  nodes: SetupNode[],
  permissions: readonly PermissionEdge[],
): SetupEdge[] {
  const byKind = new Map(nodes.map((node) => [node.data.kind, node.position]));
  const groups = new Map<string, PermissionEdge[]>();
  for (const rule of permissions) {
    if (!byKind.has(rule.from) || !byKind.has(rule.to)) continue;
    const id = `${rule.from}-${rule.to}-${rule.kind}`;
    const group = groups.get(id);
    if (group) group.push(rule);
    else groups.set(id, [rule]);
  }

  return Array.from(groups, ([id, rules]): SetupEdge => {
    const { from, to, kind } = rules[0];
    const granted = operations.filter((operation) =>
      rules.some((rule) => rule.operations.includes(operation)),
    );
    const source = byKind.get(from)!;
    const target = byKind.get(to)!;
    const sourceX = source.x;
    const targetX = target.x;
    const left = Math.min(sourceX, targetX);
    const right = Math.max(sourceX, targetX);
    const sourceSide =
      sourceX === targetX
        ? portSide(from)
        : sourceX < targetX
          ? "right"
          : "left";
    const targetSide =
      sourceX === targetX ? portSide(to) : sourceX < targetX ? "left" : "right";
    const between = nodes.filter(
      ({ position }) => position.x > left && position.x < right,
    );
    const goBelow = source.y + target.y >= 0;
    const bypassY = between.length
      ? goBelow
        ? Math.max(...between.map(({ position }) => position.y)) +
          tileHeight / 2 +
          24
        : Math.min(...between.map(({ position }) => position.y)) -
          tileHeight / 2 -
          24
      : undefined;

    return {
      id,
      source: from,
      target: to,
      sourceHandle: sourceSide === portSide(from) ? "port" : "passive",
      targetHandle: targetSide === portSide(to) ? "port" : "passive",
      ariaLabel: `${moduleInfo[from].title} to ${moduleInfo[to].title}, ${granted.map((operation) => operationLabels[operation]).join(", ")}`,
      data: { kind, from, to, operations: granted, rules, bypassY },
      className: `setup-wire-${kind}`,
      type: "setup",
      deletable: false,
      interactionWidth: 18,
    };
  });
}

type Draft = { modules: AddableKind[]; recipes: Recipe[] };

export function draftKey(accountId: string) {
  return `vox.setup.v1:${accountId}`;
}

export function loadDraft(key: string): Draft {
  const starter: Draft = { modules: [], recipes: [] };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return starter;
    const draft = JSON.parse(raw) as {
      modules?: string[];
      positions?: Partial<Record<NodeKind, XYPosition>>;
      recipes: Recipe[];
    };
    const saved = Array.isArray(draft.modules)
      ? draft.modules
      : Object.keys(draft.positions ?? {});
    const modules = [...providers, ...views].filter((kind) =>
      saved.includes(kind),
    );
    const recipes = draft.recipes.filter((recipe) => {
      const fields = sourceFields[recipe.provider];
      return (
        providers.includes(recipe.provider) &&
        views.includes(recipe.destination) &&
        modules.includes(recipe.provider) &&
        modules.includes(recipe.destination) &&
        typeof recipe.id === "string" &&
        typeof recipe.name === "string" &&
        fields.dates.includes(recipe.timestamp) &&
        (recipe.destination === "timeline" ||
          recipe.value === "count" ||
          fields.numbers.includes(recipe.value))
      );
    });
    return { modules, recipes };
  } catch {
    return starter;
  }
}

export function saveDraft(key: string, draft: Draft) {
  localStorage.setItem(key, JSON.stringify(draft));
}

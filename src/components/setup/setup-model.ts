import {
  MarkerType,
  type Edge,
  type Node,
  type XYPosition,
} from "@xyflow/react";

export const providers = ["spotify", "playstation"] as const;
export const views = ["timeline", "pulse"] as const;
export type ProviderKind = (typeof providers)[number];
export type ViewKind = (typeof views)[number];
export type AddableKind = ProviderKind | ViewKind;
export type NodeKind = "agent" | "orchestrator" | "database" | AddableKind;
export type SetupNode = Node<{ kind: NodeKind }, "setup">;
export type WireKind = "tools" | "storage" | "mapping" | "projection";
export type SetupEdge = Edge<{ kind: WireKind; from: NodeKind; to: NodeKind }>;

export const moduleInfo = {
  agent: {
    title: "Vox Agent",
    subtitle: "Assistant",
    detail: "Calls tools through the orchestrator.",
  },
  orchestrator: {
    title: "Orchestrator",
    subtitle: "Tool routing",
    detail: "Routes tool calls to the connectors attached to this workspace.",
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
    subtitle: "PS5 and PS4 activity",
    detail:
      "Per-title playtime, play count, and the first and last played times when reported.",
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
};

export type Recipe = {
  id: string;
  name: string;
  provider: ProviderKind;
  destination: ViewKind;
  timestamp: string;
  value: string;
};

const initialPositions: Record<NodeKind, XYPosition> = {
  agent: { x: 0, y: 0 },
  orchestrator: { x: 0, y: 164 },
  database: { x: 0, y: 350 },
  spotify: { x: 310, y: 110 },
  playstation: { x: 310, y: 248 },
  timeline: { x: 620, y: 110 },
  pulse: { x: 620, y: 248 },
};

export function makeNode(
  kind: NodeKind,
  position = initialPositions[kind],
): SetupNode {
  return {
    id: kind,
    type: "setup",
    position,
    data: { kind },
    ariaLabel: moduleInfo[kind].title,
    deletable: false,
  };
}

const coreKinds = ["agent", "orchestrator", "database"] as const;

export function graphEdges(nodes: SetupNode[], recipes: Recipe[]): SetupEdge[] {
  const wire = (
    source: NodeKind,
    sourceHandle: string,
    target: NodeKind,
    targetHandle: string,
    ariaLabel: string,
    kind: WireKind,
  ): SetupEdge => ({
    id: `${source}-${target}`,
    source,
    target,
    sourceHandle,
    targetHandle,
    ariaLabel,
    data: { kind, from: source, to: target },
    className:
      kind === "mapping" || kind === "projection"
        ? "setup-projection"
        : undefined,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: "var(--canvas-wire)",
      width: 14,
      height: 14,
    },
    deletable: false,
    interactionWidth: 28,
  });
  const edges = [
    wire(
      "agent",
      "down",
      "orchestrator",
      "top",
      "Agent calls the orchestrator",
      "tools",
    ),
  ];
  for (const provider of providers) {
    if (!nodes.some((node) => node.id === provider)) continue;
    edges.push(
      wire(
        "orchestrator",
        "right",
        provider,
        "left",
        "Orchestrator calls connector tools",
        "tools",
      ),
      wire(
        provider,
        "down",
        "database",
        "right-in",
        "Connector stores records in the database",
        "storage",
      ),
    );
  }
  for (const view of views) {
    const sources = providers.filter((provider) =>
      recipes.some(
        (recipe) => recipe.provider === provider && recipe.destination === view,
      ),
    );
    if (!sources.length) continue;
    edges.push(
      wire(
        view,
        "down",
        "database",
        "right-in",
        "View stores its projection in the database",
        "projection",
      ),
    );
    for (const provider of sources)
      edges.push(
        wire(
          provider,
          "right",
          view,
          "left",
          "Recipe maps connector records to the view",
          "mapping",
        ),
      );
  }
  return edges;
}

type Draft = { nodes: SetupNode[]; recipes: Recipe[] };

export function draftKey(accountId: string) {
  return `vox.setup.v1:${accountId}`;
}

export function loadDraft(key: string): Draft {
  const starter = {
    nodes: coreKinds.map((kind) => makeNode(kind)),
    recipes: [],
  };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return starter;
    const draft = JSON.parse(raw) as {
      positions: Partial<Record<NodeKind, XYPosition>>;
      recipes: Recipe[];
    };
    const optional = [...providers, ...views].filter(
      (kind) => draft.positions[kind],
    );
    const nodes = [...coreKinds, ...optional].map((kind) => {
      const position = draft.positions[kind];
      return makeNode(
        kind,
        position && Number.isFinite(position.x) && Number.isFinite(position.y)
          ? position
          : undefined,
      );
    });
    const recipes = draft.recipes.filter((recipe) => {
      const fields = sourceFields[recipe.provider];
      return (
        providers.includes(recipe.provider) &&
        views.includes(recipe.destination) &&
        nodes.some((node) => node.id === recipe.provider) &&
        nodes.some((node) => node.id === recipe.destination) &&
        typeof recipe.id === "string" &&
        typeof recipe.name === "string" &&
        fields.dates.includes(recipe.timestamp) &&
        (recipe.destination === "timeline" ||
          recipe.value === "count" ||
          fields.numbers.includes(recipe.value))
      );
    });
    return { nodes, recipes };
  } catch {
    return starter;
  }
}

export function saveDraft(key: string, nodes: SetupNode[], recipes: Recipe[]) {
  localStorage.setItem(
    key,
    JSON.stringify({
      positions: Object.fromEntries(
        nodes.map(({ id, position }) => [id, position]),
      ),
      recipes,
    }),
  );
}

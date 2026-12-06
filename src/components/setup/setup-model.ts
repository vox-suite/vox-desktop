import type { Edge, Node, XYPosition } from "@xyflow/react";

export const providers = ["spotify", "playstation"] as const;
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
export type CanvasLink = { from: NodeKind; to: NodeKind };
export type WireKind =
  "tools" | "storage" | "mapping" | "projection" | "manual";
export type WireCategory = Exclude<WireKind, "projection">;
export type SetupEdge = Edge<CanvasLink & { kind: WireKind; bypassY?: number }>;

export function wireCategory(kind: WireKind): WireCategory {
  return kind === "projection" ? "storage" : kind;
}

export function portSide(kind: NodeKind) {
  return nodeFamily[kind] === "core" ? "right" : "left";
}

export function linkId(from: NodeKind, to: NodeKind) {
  return `${from}-${to}`;
}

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
    subtitle: "Console activity",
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

function viewParents(view: ViewKind, recipes: Recipe[]): ProviderKind[] {
  return providers.filter((provider) =>
    recipes.some(
      (recipe) => recipe.provider === provider && recipe.destination === view,
    ),
  );
}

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
  recipes: Recipe[],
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
      makeNode(
        kind,
        { x: coreX + bankStep, y: bankY(index, connectors.length) },
        ["orchestrator"],
      ),
    ),
    ...destinations.map((kind, index) =>
      makeNode(
        kind,
        { x: coreX + bankStep * 2, y: bankY(index, destinations.length) },
        viewParents(kind, recipes),
      ),
    ),
  ];
}

export function graphEdges(
  nodes: SetupNode[],
  recipes: Recipe[],
  links: CanvasLink[],
): SetupEdge[] {
  const byKind = new Map(nodes.map((node) => [node.data.kind, node.position]));
  const wire = (
    from: NodeKind,
    to: NodeKind,
    ariaLabel: string,
    kind: WireKind,
  ): SetupEdge => {
    const source = byKind.get(from);
    const target = byKind.get(to);
    const sourceX = source?.x ?? 0;
    const targetX = target?.x ?? 0;
    const left = Math.min(sourceX, targetX);
    const right = Math.max(sourceX, targetX);
    const sourceSide =
      sourceX === targetX ? portSide(from) : sourceX < targetX ? "right" : "left";
    const targetSide =
      sourceX === targetX ? portSide(to) : sourceX < targetX ? "left" : "right";
    const between = nodes.filter(
      ({ position }) => position.x > left && position.x < right,
    );
    const goBelow = (source?.y ?? 0) + (target?.y ?? 0) >= 0;
    const bypassY = between.length
      ? goBelow
        ? Math.max(...between.map(({ position }) => position.y)) + tileHeight / 2 + 24
        : Math.min(...between.map(({ position }) => position.y)) - tileHeight / 2 - 24
      : undefined;

    return {
      id: linkId(from, to),
      source: from,
      target: to,
      sourceHandle: sourceSide === portSide(from) ? "port" : "passive",
      targetHandle: targetSide === portSide(to) ? "port" : "passive",
      ariaLabel,
      data: { kind, from, to, bypassY },
      className: `setup-wire-${kind}`,
      type: "setup",
      deletable: false,
      interactionWidth: 18,
    };
  };
  const edges = [
    wire("agent", "orchestrator", "Agent calls the orchestrator", "tools"),
  ];
  for (const provider of providers) {
    if (!nodes.some((node) => node.id === provider)) continue;
    edges.push(
      wire(
        "orchestrator",
        provider,
        "Orchestrator calls connector tools",
        "tools",
      ),
      wire(
        provider,
        "database",
        "Connector stores records in the database",
        "storage",
      ),
    );
  }
  for (const view of views) {
    const sources = viewParents(view, recipes);
    if (!sources.length) continue;
    edges.push(
      wire(
        view,
        "database",
        "View stores its projection in the database",
        "projection",
      ),
    );
    for (const provider of sources) {
      edges.push(
        wire(
          provider,
          view,
          "Recipe maps connector records to the view",
          "mapping",
        ),
      );
    }
  }
  for (const { from, to } of links) {
    if (
      !edges.some(
        (edge) => edge.id === linkId(from, to) || edge.id === linkId(to, from),
      )
    ) {
      edges.push(
        wire(
          from,
          to,
          `${moduleInfo[from].title} links to ${moduleInfo[to].title}`,
          "manual",
        ),
      );
    }
  }
  return edges;
}

type Draft = { modules: AddableKind[]; recipes: Recipe[]; links: CanvasLink[] };

export function draftKey(accountId: string) {
  return `vox.setup.v1:${accountId}`;
}

export function loadDraft(key: string): Draft {
  const starter: Draft = { modules: [], recipes: [], links: [] };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return starter;
    const draft = JSON.parse(raw) as {
      modules?: string[];
      positions?: Partial<Record<NodeKind, XYPosition>>;
      recipes: Recipe[];
      links?: CanvasLink[];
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
    const nodeIds: readonly NodeKind[] = [...builtInKinds, ...modules];
    const links = Array.isArray(draft.links)
      ? draft.links.filter(
          (link) =>
            link &&
            link.from !== link.to &&
            nodeIds.includes(link.from) &&
            nodeIds.includes(link.to),
        )
      : [];
    return { modules, recipes, links };
  } catch {
    return starter;
  }
}

export function saveDraft(key: string, draft: Draft) {
  localStorage.setItem(key, JSON.stringify(draft));
}

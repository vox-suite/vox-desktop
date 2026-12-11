import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearBufferedCanvasActivity,
  publishCanvasActivity,
  subscribeAgentTrace,
  subscribeCanvasEdge,
} from "../src/components/setup/canvas-activity.ts";
import {
  compatibleExports,
  exportLabel,
  graphEdges,
  coreOrbitRadius,
  connectorOrbitRadius,
  layoutNodes,
  parseModuleLinks,
  parseTopology,
  traceSteps,
  type ModuleDefinition,
} from "../src/components/setup/setup-model.ts";

function fixture(id: string, kind: ModuleDefinition["kind"]): ModuleDefinition {
  return {
    id,
    label: id,
    description: id,
    kind,
    available: true,
    setup: null,
    resources: [],
    exports: [],
    inputs: [],
    slots: [],
  };
}

const modules = [
  { ...fixture("agent", "core"), setup: { kind: "chat" as const } },
  fixture("orchestrator", "core"),
  fixture("model", "core"),
  fixture("spotify", "connector"),
  fixture("database", "core"),
  fixture("timeline", "module"),
];
test("Connections draws server grants and keeps per-account scopes inspectable", () => {
  const topology = parseTopology({
    coverage: "partial",
    modules,
    edges: [
      {
        id: "agent-call",
        from: "agent",
        to: "orchestrator",
        kind: "invocation",
        operations: ["invoke"],
        purpose: "Route agent tools",
        resource: null,
        instance_id: null,
      },
      ...["first", "second"].map((account) => ({
        id: `spotify-${account}`,
        from: "spotify",
        to: "database",
        kind: "storage",
        operations: ["read", "write"],
        purpose: "Store playback records",
        resource: "playback",
        instance_id: account,
      })),
    ],
  });
  const nodes = layoutNodes(topology.modules);
  const edges = graphEdges(nodes, topology.edges);

  assert.equal(topology.coverage, "partial");
  assert.deepEqual(
    edges.map(({ source, target }) => [source, target]),
    [
      ["agent", "orchestrator"],
      ["spotify", "database"],
    ],
  );
  assert.deepEqual(edges[1].data?.operations, ["read", "write"]);
  assert.equal(edges[1].data?.wire.label, "Read + Write");
  assert.equal(edges[1].data?.playbackFlow, "write");
  assert.notEqual(edges[0].data?.wire.color, edges[1].data?.wire.color);
  assert.deepEqual(
    edges[1].data?.rules.map((rule) => rule.instance_id),
    ["first", "second"],
  );
  assert.deepEqual(graphEdges(nodes, []), []);
});

test("the core forms a triangle with Database facing Timeline", () => {
  const nodes = layoutNodes(modules);
  const agent = nodes.find(({ id }) => id === "agent")!;
  const database = nodes.find(({ id }) => id === "database")!;
  const spotify = nodes.find(({ id }) => id === "spotify")!;
  const timeline = nodes.find(({ id }) => id === "timeline")!;
  const radius = ({ position: { x, y } }: typeof agent) =>
    Math.round(Math.hypot(x, y));
  assert.deepEqual(agent.position, { x: 0, y: 0 });
  assert.equal(radius(database), coreOrbitRadius);
  assert.equal(radius(spotify), connectorOrbitRadius);
  assert.deepEqual(database.position, { x: coreOrbitRadius, y: 0 });
  assert.ok(spotify.position.x > 0 && spotify.position.y < 0);
  assert.equal(nodes.find(({ id }) => id === "orchestrator")?.data.angle, -120);
  assert.equal(nodes.find(({ id }) => id === "model")?.data.angle, 120);
  assert.equal(timeline.position.y, 0);
  assert.ok(timeline.height! > timeline.width!);
  assert.ok(timeline.position.x > connectorOrbitRadius);
});

test("declared capabilities stay on the module and only invoked tools receive a trace", () => {
  const provider = {
    ...fixture("provider", "connector"),
    resources: [
      { name: "events", label: "Saved items", icon: "database", fields: {} },
    ],
    exports: [
      {
        id: "activity",
        resource: "events",
        fields: ["title"],
        purpose: "Show activity",
      },
    ],
    capabilities: [
      {
        id: "recent_items",
        label: "Recent items",
        purpose: "List recent items",
        icon: "route",
        operation: "project",
        export_id: "activity",
      },
      { id: "find_item", label: "Find item", purpose: "Find an item" },
    ],
  };
  const topology = parseTopology({
    coverage: "partial",
    modules: [provider],
    edges: [],
  });
  const nodes = layoutNodes(topology.modules);
  const invokedTool = "capability:provider:tool:find_item";
  assert.equal(nodes.length, 1);
  assert.equal(exportLabel(topology.modules[0], "activity"), "Saved items");
  assert.equal(
    nodes[0].data.capabilities.find(({ id }) => id === "recent_items")?.icon,
    "route",
  );

  const traces: string[][] = [];
  const unsubscribe = subscribeAgentTrace((trace) =>
    traces.push(traceSteps(trace, "agent")),
  );
  publishCanvasActivity({ type: "agent_trace", phase: "discover" });
  publishCanvasActivity({
    type: "agent_trace",
    phase: "invoke",
    module: "provider",
    capability: "find_item",
  });
  publishCanvasActivity({
    type: "agent_trace",
    phase: "invoke",
    module: "provider",
  });
  publishCanvasActivity({
    type: "agent_trace",
    phase: "invoke",
    module: "provider",
    capability: "find_item",
    from_agent: false,
  });
  unsubscribe();

  assert.deepEqual(traces, [
    ["agent:orchestrator:invocation", "orchestrator"],
    [
      "agent:orchestrator:invocation",
      "orchestrator",
      "orchestrator:provider:invocation",
      "provider",
      invokedTool,
    ],
    [
      "orchestrator",
      "orchestrator:provider:invocation",
      "provider",
      invokedTool,
    ],
  ]);
});

test("Spotify’s emitter connects to Timeline and has its own live trace", () => {
  const capability = "emit_songs_played_event";
  const topology = parseTopology({
    coverage: "partial",
    modules: [
      {
        ...fixture("spotify", "connector"),
        resources: [{ name: "playback", fields: {} }],
        capabilities: [
          {
            id: "get_songs_played",
            label: "Get songs",
            purpose: "Read playback",
            operation: "read",
          },
          {
            id: "sync_songs_played",
            label: "Sync songs",
            purpose: "Save plays",
            operation: "sync",
          },
          {
            id: capability,
            label: "Emit songs played event",
            purpose: "Publish change",
            operation: "emit",
          },
        ],
      },
      fixture("timeline", "module"),
      fixture("database", "core"),
    ],
    edges: [
      {
        id: "playback-to-timeline",
        from: "spotify",
        to: "timeline",
        kind: "event_delivery",
        operations: ["publish"],
        purpose: "Deliver committed changes to Songs played",
        resource: "playback",
        instance_id: "spotify-account",
        source_capability: capability,
      },
    ],
  });
  const nodes = layoutNodes(topology.modules);
  const emitter = `capability:spotify:tool:${capability}`;
  assert.equal(
    nodes.find(({ id }) => id === "spotify")?.data.capabilities.length,
    3,
  );
  const delivery = graphEdges(nodes, topology.edges).find(
    ({ data }) => data?.kind === "event_delivery",
  )!;
  assert.equal(delivery.source, "spotify");
  assert.equal(delivery.target, "timeline");
  assert.equal(delivery.data?.playbackFlow, "delivery");

  const traces: string[][] = [];
  const unsubscribe = subscribeAgentTrace((trace) =>
    traces.push(traceSteps(trace, "agent")),
  );
  for (const listener of [null, "timeline"]) {
    publishCanvasActivity({
      type: "connector_event",
      module: "spotify",
      capability,
      listener,
    });
  }
  unsubscribe();
  assert.deepEqual(traces, [
    ["spotify", emitter],
    [emitter, delivery.id, "timeline"],
  ]);
});

test("Connections rejects a snapshot with a malformed permission", () => {
  assert.throws(() =>
    parseTopology({
      coverage: "partial",
      modules,
      edges: [
        {
          id: "agent-call",
          from: "agent",
          to: "orchestrator",
          kind: "invocation",
          operations: [1],
          purpose: "Route agent tools",
          resource: null,
          instance_id: null,
        },
      ],
    }),
  );
});

test("Connections renders a new API module and operation without changing the renderer", () => {
  const rule = {
    id: "custom-export",
    from: "future_module",
    to: "timeline",
    kind: "subscription",
    operations: ["publish", "future-operation"],
    purpose: "Deliver track records",
    resource: "playback",
    instance_id: "account",
  };
  const future = {
    ...fixture("future_module", "module"),
    label: "Listening Notes",
  };
  const snapshot = parseTopology({
    coverage: "complete",
    modules: [...modules, future],
    edges: [rule, { ...rule, id: "hidden", from: "undisclosed" }],
  });
  const nodes = layoutNodes(snapshot.modules);
  assert.equal(
    nodes.find((node) => node.id === future.id)?.ariaLabel,
    "Listening Notes",
  );
  const edges = graphEdges(nodes, snapshot.edges);
  assert.equal(edges.length, 1);
  assert.deepEqual(edges[0].data?.operations, rule.operations);
  assert.equal(edges[0].data?.from.id, future.id);
});

test("Module inputs match declared schemas across scoped accounts and internal instances", () => {
  const module = {
    ...fixture("notes", "module"),
    inputs: [
      {
        id: "source",
        schema: "TimelineEntryV1",
        purpose: "Summarize user notes",
      },
    ],
  };
  const source = {
    ...fixture("timeline", "module"),
    instance_id: "timeline-instance",
    exports: [
      {
        id: "entries",
        schema: "TimelineEntryV1",
        resource: "entries",
        fields: ["title"],
        purpose: "Read user notes",
      },
    ],
  };
  const compatible = {
    ...fixture("notes_archive", "connector"),
    exports: [
      ...source.exports,
      { ...source.exports[0], id: "different", schema: "WrongSchema" },
    ],
  };
  const accounts = ["first", "second"].map((id) => ({
    provider: compatible.id,
    instance_id: id,
    account_id: id,
    display_name: null,
  }));
  const existing = {
    id: "enabled",
    source: { module: compatible.id, instance_id: "first", export: "entries" },
    target_module: "notes",
    input: "source",
  };
  const active = parseModuleLinks({ links: [existing] });
  const catalog = [module, source, compatible];
  const candidates = compatibleExports(module, catalog, accounts, active);
  assert.deepEqual(
    Array.from(
      candidates.values(),
      ({ request }) => request.source.instance_id,
    ),
    ["timeline-instance", "second"],
  );
  assert.throws(() =>
    parseModuleLinks({ links: [{ ...existing, source: null }] }),
  );
});

test("Storage activity needs a matching edge, account and operation and carries the committed count", () => {
  const rule = {
    id: "spotify-playback",
    from: "spotify",
    to: "database",
    kind: "storage",
    operations: ["read", "write"],
    purpose: "Store playback",
    resource: "playback",
    instance_id: "account",
  } as const;
  const accepted: { id: string; count?: number }[] = [];
  const unsubscribe = subscribeCanvasEdge(
    [{ ...rule, operations: [...rule.operations] }],
    ({ id, count }) => accepted.push({ id, count }),
  );
  const event = {
    type: "canvas_activity",
    id: "committed-write",
    count: 3,
    edge_id: rule.id,
    from: rule.from,
    to: rule.to,
    operation: "storage.write",
    instance_id: rule.instance_id,
  };

  publishCanvasActivity({ ...event, edge_id: "previous-edge" });
  publishCanvasActivity({ ...event, instance_id: "different-account" });
  publishCanvasActivity({ ...event, operation: "storage.delete" });
  assert.deepEqual(accepted, []);
  publishCanvasActivity(event);
  assert.deepEqual(accepted, [{ id: "committed-write", count: 3 }]);

  unsubscribe();
  clearBufferedCanvasActivity();
});

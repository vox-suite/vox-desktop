import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearBufferedCanvasActivity,
  publishCanvasActivity,
  subscribeCanvasEdge,
} from "../src/components/setup/canvas-activity.ts";
import {
  compatibleExports,
  graphEdges,
  layoutNodes,
  parseModuleLinks,
  parseTopology,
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
  assert.deepEqual(
    edges[1].data?.rules.map((rule) => rule.instance_id),
    ["first", "second"],
  );
  assert.deepEqual(graphEdges(nodes, []), []);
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

test("Storage activity needs a matching edge, account and operation", () => {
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
  const accepted: string[] = [];
  const unsubscribe = subscribeCanvasEdge(
    [{ ...rule, operations: [...rule.operations] }],
    ({ id }) => accepted.push(id),
  );
  const event = {
    type: "canvas_activity",
    id: "committed-write",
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
  assert.deepEqual(accepted, ["committed-write"]);

  unsubscribe();
  clearBufferedCanvasActivity();
});

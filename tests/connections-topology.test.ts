import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearBufferedCanvasActivity,
  publishCanvasActivity,
  subscribeCanvasEdge,
} from "../src/components/setup/canvas-activity.ts";
import {
  graphEdges,
  layoutNodes,
  parseTopology,
} from "../src/components/setup/setup-model.ts";

test("Connections draws server grants and keeps per-account scopes inspectable", () => {
  const topology = parseTopology({
    coverage: "partial",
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
  const nodes = layoutNodes(["spotify", "timeline"], topology.edges);
  const edges = graphEdges(nodes, topology.edges);

  assert.equal(topology.coverage, "partial");
  assert.deepEqual(edges.map(({ source, target }) => [source, target]), [
    ["agent", "orchestrator"],
    ["spotify", "database"],
  ]);
  assert.deepEqual(edges[1].data?.operations, ["read", "write"]);
  assert.deepEqual(edges[1].data?.rules.map((rule) => rule.instance_id), [
    "first",
    "second",
  ]);
  assert.deepEqual(graphEdges(nodes, []), []);
});

test("Connections rejects a snapshot with a malformed permission", () => {
  assert.throws(() => parseTopology({
    coverage: "partial",
    edges: [{
      id: "agent-call",
      from: "agent",
      to: "orchestrator",
      kind: "invocation",
      operations: [1],
      purpose: "Route agent tools",
      resource: null,
      instance_id: null,
    }],
  }));
});

test("Connections preserves known grants alongside future permissions", () => {
  const rule = {
    id: "spotify-playback",
    from: "spotify",
    to: "database",
    kind: "storage",
    operations: ["read", "write"],
    purpose: "Store playback",
    resource: "playback",
    instance_id: "account",
  };
  const snapshot = parseTopology({
    coverage: "complete",
    edges: [
      { ...rule, id: "new-module", from: "future_module" },
      { ...rule, id: "new-kind", kind: "subscription" },
      { ...rule, operations: [...rule.operations, "future-operation"] },
    ],
  });

  assert.deepEqual(snapshot, { coverage: "partial", edges: [rule] });
  assert.deepEqual(parseTopology({ coverage: "complete", edges: [rule] }), {
    coverage: "complete",
    edges: [rule],
  });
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

import type { LiveEvent } from "@/platform";
import type { AgentTrace, Operation, PermissionEdge } from "./setup-model";

export type CanvasActivity = {
  id: string;
  edgeId: string;
  instanceId: string | null;
  operation: Operation;
  count?: number;
};

const updates = new EventTarget();
const recent = new Map<
  string,
  { activity: CanvasActivity; receivedAt: number }
>();
const storageOperations = {
  "storage.write": "write",
  "storage.delete": "delete",
} as const;

export function clearBufferedCanvasActivity() {
  recent.clear();
}

export function publishCanvasActivity(event: LiveEvent) {
  if (
    event.type === "connector_event" &&
    typeof event.module === "string" &&
    typeof event.capability === "string" &&
    (event.listener === null || typeof event.listener === "string")
  ) {
    updates.dispatchEvent(
      new CustomEvent<AgentTrace>("agent_trace", {
        detail: {
          phase: "connector_event",
          module: event.module,
          capability: event.capability,
          listener: event.listener,
        },
      }),
    );
    return;
  }
  if (event.type === "agent_trace") {
    if (event.phase === "discover") {
      updates.dispatchEvent(
        new CustomEvent<AgentTrace>("agent_trace", {
          detail: { phase: "discover" },
        }),
      );
    } else if (
      event.phase === "invoke" &&
      typeof event.module === "string" &&
      typeof event.capability === "string"
    ) {
      updates.dispatchEvent(
        new CustomEvent<AgentTrace>("agent_trace", {
          detail: {
            phase: "invoke",
            module: event.module,
            capability: event.capability,
            fromAgent: event.from_agent !== false,
          },
        }),
      );
    }
    return;
  }
  if (
    event.type === "canvas_activity" &&
    typeof event.from === "string" &&
    typeof event.to === "string" &&
    typeof event.id === "string" &&
    typeof event.edge_id === "string" &&
    typeof event.instance_id === "string" &&
    (event.operation === "storage.write" ||
      event.operation === "storage.delete")
  ) {
    const route = JSON.stringify([event.from, event.to]);
    const activity: CanvasActivity = {
      id: event.id,
      edgeId: event.edge_id,
      instanceId: event.instance_id,
      operation: storageOperations[event.operation],
      count:
        typeof event.count === "number" &&
        Number.isSafeInteger(event.count) &&
        event.count > 0
          ? event.count
          : undefined,
    };
    updates.dispatchEvent(
      new CustomEvent("storage_activity", {
        detail: { ...activity, from: event.from, to: event.to },
      }),
    );
    recent.set(route, { activity, receivedAt: performance.now() });
    updates.dispatchEvent(new CustomEvent(route, { detail: activity }));
  }
}

export function subscribeAgentTrace(onTrace: (trace: AgentTrace) => void) {
  const listener = (event: Event) =>
    onTrace((event as CustomEvent<AgentTrace>).detail);
  updates.addEventListener("agent_trace", listener);
  return () => updates.removeEventListener("agent_trace", listener);
}

export function subscribeCanvasEdge(
  rules: PermissionEdge[],
  onActivity: (activity: CanvasActivity) => void,
) {
  const { from, to } = rules[0];
  const route = JSON.stringify([from, to]);
  const consume = (activity: CanvasActivity) => {
    if (
      !rules.some(
        (rule) =>
          rule.id === activity.edgeId &&
          rule.instance_id === activity.instanceId &&
          rule.operations.includes(activity.operation),
      )
    )
      return;
    recent.delete(route);
    onActivity(activity);
  };
  const listener = (event: Event) =>
    consume((event as CustomEvent<CanvasActivity>).detail);
  updates.addEventListener(route, listener);
  // An initial import can commit before its account status renders the edge.
  const buffered = recent.get(route);
  if (buffered && performance.now() - buffered.receivedAt < 3_000) {
    consume(buffered.activity);
  }
  return () => updates.removeEventListener(route, listener);
}

type StorageActivity = CanvasActivity & { from: string; to: string };
export function subscribeStorageActivity(
  onActivity: (activity: StorageActivity) => void,
) {
  const listener = (event: Event) =>
    onActivity((event as CustomEvent<StorageActivity>).detail);
  updates.addEventListener("storage_activity", listener);
  return () => updates.removeEventListener("storage_activity", listener);
}

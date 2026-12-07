import type { LiveEvent } from "@/platform";
import type { Operation, PermissionEdge } from "./setup-model";

type CanvasActivity = {
  id: string;
  edgeId: string;
  instanceId: string | null;
  operation: Operation;
};

const updates = new EventTarget();
const recent = new Map<string, { activity: CanvasActivity; receivedAt: number }>();
const storageOperations = {
  "storage.write": "write",
  "storage.delete": "delete",
} as const;

export function clearBufferedCanvasActivity() {
  recent.clear();
}

export function publishCanvasActivity(event: LiveEvent) {
  if (
    event.type === "canvas_activity" &&
    typeof event.from === "string" &&
    typeof event.to === "string" &&
    typeof event.id === "string" &&
    typeof event.edge_id === "string" &&
    typeof event.instance_id === "string" &&
    (event.operation === "storage.write" || event.operation === "storage.delete")
  ) {
    const route = JSON.stringify([event.from, event.to]);
    const activity: CanvasActivity = {
      id: event.id,
      edgeId: event.edge_id,
      instanceId: event.instance_id,
      operation: storageOperations[event.operation],
    };
    recent.set(route, { activity, receivedAt: performance.now() });
    updates.dispatchEvent(new CustomEvent(route, { detail: activity }));
  }
}

export function subscribeCanvasEdge(
  rules: PermissionEdge[],
  onActivity: (activity: CanvasActivity) => void,
) {
  const { from, to } = rules[0];
  const route = JSON.stringify([from, to]);
  const consume = (activity: CanvasActivity) => {
    if (!rules.some((rule) =>
      rule.id === activity.edgeId &&
      rule.instance_id === activity.instanceId &&
      rule.operations.includes(activity.operation)
    )) return;
    recent.delete(route);
    onActivity(activity);
  };
  const listener = (event: Event) => consume((event as CustomEvent<CanvasActivity>).detail);
  updates.addEventListener(route, listener);
  // An initial import can commit before its account status renders the edge.
  const buffered = recent.get(route);
  if (buffered && performance.now() - buffered.receivedAt < 3_000) {
    consume(buffered.activity);
  }
  return () => updates.removeEventListener(route, listener);
}

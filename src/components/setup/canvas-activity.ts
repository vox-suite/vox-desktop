import type { LiveEvent } from "@/platform";
import { isProvider } from "./setup-model";

const updates = new EventTarget();
const recent = new Map<string, { id: string; receivedAt: number }>();

export function clearBufferedCanvasActivity() {
  recent.clear();
}

export function publishCanvasActivity(event: LiveEvent) {
  if (
    event.type === "canvas_activity" &&
    typeof event.from === "string" &&
    typeof event.to === "string" &&
    typeof event.id === "string"
  ) {
    const route = JSON.stringify([event.from, event.to]);
    if (isProvider(event.from) && event.to === "database")
      recent.set(route, { id: event.id, receivedAt: performance.now() });
    updates.dispatchEvent(new CustomEvent(route, { detail: event.id }));
  }
}

export function subscribeCanvasEdge(
  from: string,
  to: string,
  onActivity: (id: string) => void,
) {
  const route = JSON.stringify([from, to]);
  const listener = (event: Event) => {
    recent.delete(route);
    onActivity((event as CustomEvent<string>).detail);
  };
  updates.addEventListener(route, listener);
  // An initial import can commit before its account status renders the edge.
  const buffered = recent.get(route);
  recent.delete(route);
  if (buffered && performance.now() - buffered.receivedAt < 3_000) {
    onActivity(buffered.id);
  }
  return () => updates.removeEventListener(route, listener);
}

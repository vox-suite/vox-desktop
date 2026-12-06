import type { LiveEvent } from "@/platform";

const updates = new EventTarget();

export function publishCanvasActivity(event: LiveEvent) {
  if (
    event.type === "canvas_activity" &&
    typeof event.from === "string" &&
    typeof event.to === "string" &&
    typeof event.id === "string"
  ) {
    updates.dispatchEvent(new CustomEvent(JSON.stringify([event.from, event.to]), { detail: event.id }));
  }
}

export function subscribeCanvasEdge(from: string, to: string, onActivity: (id: string) => void) {
  const route = JSON.stringify([from, to]);
  const listener = (event: Event) => onActivity((event as CustomEvent<string>).detail);
  updates.addEventListener(route, listener);
  return () => updates.removeEventListener(route, listener);
}

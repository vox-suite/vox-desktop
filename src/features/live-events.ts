import type { LiveEvent } from "@/platform";

export function reconnected(event: LiveEvent) {
  return (
    event.type === "live_reconnected" ||
    (event.type === "canvas_stream" && event.connected === true)
  );
}

export function committed(event: LiveEvent, source: string) {
  return (
    event.type === "canvas_activity" &&
    event.from === source &&
    event.to === "database" &&
    (event.operation === "storage.write" ||
      event.operation === "storage.delete")
  );
}

export function timelineChanged(event: LiveEvent) {
  return (
    committed(event, "timeline") ||
    event.type === "timeline_updated" ||
    event.type === "connector_status" ||
    reconnected(event)
  );
}

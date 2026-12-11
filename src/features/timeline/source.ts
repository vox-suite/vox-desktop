import type { TimelineEntry } from "./api";
import { BRANDS } from "@/components/connected-apps/brands";

export function connector(entry: TimelineEntry): string {
  const sources = entry.evidence.map(({ source_type }) => {
    if (source_type === "google_maps") return "maps_timeline";
    if (source_type === "youtube_history") return "youtube";
    if (source_type === "google_takeout") {
      const content = entry.event.content;
      return content && typeof content === "object" && "video_id" in content
        ? "youtube"
        : "maps_timeline";
    }
    return source_type;
  });
  return (
    sources.find((source) => Object.hasOwn(BRANDS, source)) ??
    sources[0] ??
    "manual"
  );
}

const sourceLabels: Record<string, string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  maps_timeline: "Google Maps",
  playstation: "PlayStation",
  spotify: "Spotify",
  youtube: "YouTube",
  devrev: "DevRev",
  github: "GitHub",
  strava: "Strava",
  steam: "Steam",
  swiggy: "Swiggy",
  manual: "Manual",
};

export function sourceLabel(source: string) {
  return Object.hasOwn(sourceLabels, source)
    ? sourceLabels[source]
    : source.replaceAll("_", " ");
}

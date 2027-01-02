import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Circle } from "lucide-react";
import { FlightDetails, type FlightSelection } from "./flight-details";
import { FlightModel } from "./flight-model";
import type { maplibregl } from "@/lib/maplibre";
import {
  airborne,
  flightTrail,
  projectFlight,
  trackFlights,
  refreshMs,
  type FlightTrack,
  type Feed,
} from "@/features/home/flights";

type Snapshot = { planes: FlightTrack[]; message?: string };
type Marker = {
  plane: FlightTrack;
  trail: ReturnType<typeof flightTrail>;
  x: number;
  y: number;
  angle: number;
  size: number;
  label: boolean;
};

// Share a single short-lived area request across focus changes and toggles.
let pending:
  { key: string; until: number; response: Promise<Feed> } | undefined;
let limitUntil = 0;
async function lookup(map: maplibregl.Map) {
  const { lat, lng } = map.getCenter();
  const latCell = Math.round(lat * 4);
  const lngCell = Math.round(lng * 4);
  const key = latCell + "/" + lngCell;
  if (Date.now() < limitUntil)
    return { planes: [], message: "Flight limit reached", until: limitUntil };
  if (!pending || pending.key !== key || pending.until <= Date.now()) {
    pending = {
      key,
      until: Date.now() + refreshMs,
      response: invoke<Feed>("home_flights", { latCell, lngCell }),
    };
  }
  const { response, until } = pending;
  const feed = await response;
  if ("retryAfter" in feed) {
    limitUntil = Date.now() + Math.max(30, feed.retryAfter) * 1000;
    return { planes: [], message: "Flight limit reached", until: limitUntil };
  }
  return { planes: airborne(feed, Date.now()), until };
}

export function HomeFlights({ map }: { map: maplibregl.Map }) {
  const [snapshot, setSnapshot] = useState<Snapshot>({
    planes: [],
    message: "Checking flights…",
  });
  const [selection, setSelection] = useState<FlightSelection | null>(null);
  const close = useCallback(() => setSelection(null), []);
  const [markers, setMarkers] = useState<Marker[]>([]);
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const result = await lookup(map);
        if (!active) return;
        setSnapshot((previous) => ({
          ...result,
          planes: trackFlights(result.planes, previous.planes),
        }));
        setSelection((current) => {
          if (!current) return null;
          const plane = result.planes.find(
            (p) =>
              p.id === current.plane.id &&
              p.callsign === current.plane.callsign,
          );
          return plane && plane.time > current.plane.time
            ? { ...current, plane }
            : current;
        });
        timer = window.setTimeout(
          poll,
          Math.max(1000, result.until - Date.now()),
        );
      } catch {
        if (!active) return;
        setSnapshot({ planes: [], message: "Flight data unavailable" });
        timer = window.setTimeout(poll, 60000);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [map]);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const host = map.getContainer();
    const project = (point: [number, number]) => map.project(point);
    const pane = host.closest(".vox-map-inset");
    let hadMarkers = true;
    function draw() {
      if (!snapshot.planes.length) {
        if (hadMarkers) setMarkers([]);
        hadMarkers = false;
        return;
      }
      const { width, height, left, top } = host.getBoundingClientRect();
      const overlays = Array.from(
        pane?.querySelectorAll(
          ".home-clock, .home-call, .home-dock, .home-map-tools, .home-flight-status",
        ) ?? [],
        (el) => el.getBoundingClientRect(),
      );
      const pin = host
        .querySelector(".vox-hud-marker__pin")
        ?.getBoundingClientRect();
      const now = Date.now();
      const size = Math.min(64, 40 + (map.getZoom() - 11) * 4);
      const next: Marker[] = [];
      for (const plane of snapshot.planes) {
        const point = projectFlight(
          plane,
          now,
          !motion.matches,
          project,
          width,
          height,
        );
        if (!point) continue;
        const { x, y, angle } = point;
        // Exclude fixes covered by Home chrome, even while the camera orbits.
        const covered = (
          yOffset: number,
          halfWidth: number,
          halfHeight: number,
        ) =>
          overlays.some(
            (rect) =>
              x + left > rect.left - halfWidth &&
              x + left < rect.right + halfWidth &&
              y + yOffset + top > rect.top - halfHeight &&
              y + yOffset + top < rect.bottom + halfHeight,
          );
        if (covered(0, size * 0.43, size * 0.43)) continue;
        const labelOffset = size * 0.45 + 10;
        const nearPin =
          pin &&
          Math.abs(x + left - (pin.left + pin.width / 2)) < 56 &&
          Math.abs(y + top + labelOffset - (pin.top + pin.height / 2)) < 22;
        let label =
          !nearPin &&
          !covered(labelOffset, 45, 11) &&
          y + size / 2 + 22 < height &&
          x > 45 &&
          x < width - 45;
        // At city scale shrink close pairs without moving their coordinates.
        let span = size;
        for (const other of next) {
          const dx = Math.abs(other.x - x);
          const dy = Math.abs(other.y - y);
          if (dx >= 88 || dy >= size) continue;
          const clearance = Math.max(20, Math.hypot(dx, dy));
          other.size = Math.min(other.size, clearance);
          span = Math.min(span, clearance);
          if (other.label && other.y < y) other.label = false;
          else label = false;
        }
        next.push({ plane, x, y, angle, size: span, label, trail: [] });
      }
      for (const marker of next) {
        const dots = flightTrail(marker.plane, marker, marker.size, project);
        for (const dot of dots) {
          if (
            overlays.some(
              (rect) =>
                dot.x + left >= rect.left - 3 &&
                dot.x + left <= rect.right + 3 &&
                dot.y + top >= rect.top - 3 &&
                dot.y + top <= rect.bottom + 3,
            )
          )
            break;
          marker.trail.push(dot);
        }
      }
      if (next.length || hadMarkers) setMarkers(next);
      hadMarkers = next.length > 0;
    }
    draw();
    map.on("move", draw);
    map.on("resize", draw);
    motion.addEventListener("change", draw);
    // Expire stale fixes even with a stationary, reduced-motion camera.
    const timer = window.setInterval(draw, 1000);
    return () => {
      map.off("move", draw);
      map.off("resize", draw);
      motion.removeEventListener("change", draw);
      clearInterval(timer);
    };
  }, [map, snapshot]);

  return (
    <>
      <div className="home-airspace">
        <svg
          className="home-flight-trails"
          width="100%"
          height="100%"
          aria-hidden
        >
          {markers.map(({ plane, trail }) => (
            <g key={plane.id}>
              {trail.map(({ x, y }, i) => (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r="1.55"
                  opacity={0.92 - i * 0.067}
                />
              ))}
            </g>
          ))}
        </svg>
        {markers.map(({ plane, x, y, angle, size, label }) => (
          <button
            type="button"
            key={plane.id}
            className="home-aircraft"
            aria-haspopup="dialog"
            aria-expanded={selection?.plane.id === plane.id}
            onPointerDown={(event) => {
              if (event.button === 0)
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onClick={(event) => {
              if (selection?.plane.id === plane.id) return close();
              const host = map.getContainer();
              setSelection({
                plane,
                trigger: event.currentTarget,
                left: (100 * x) / host.clientWidth,
                top: (100 * y) / host.clientHeight,
              });
            }}
            aria-label={`${plane.name}, ${plane.altitude} feet`}
            style={{
              width: size,
              height: size,
              transform: `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`,
            }}
          >
            {plane.moving ? (
              <FlightModel angle={angle} />
            ) : (
              <Circle aria-hidden size={10} />
            )}
            {label && <span>{plane.name}</span>}
          </button>
        ))}
        {selection && (
          <FlightDetails
            key={selection.plane.id}
            selection={selection}
            boundary={map.getContainer()}
            close={close}
          />
        )}
      </div>
      <div
        className="home-flight-status"
        role="status"
        title="Estimated positions and trails from adsb.lol · ODbL 1.0 · Updates every 30 seconds"
      >
        {snapshot.message ??
          (markers.length ? `${markers.length} in view` : "No flights in view")}
        <span> adsb.lol</span>
      </div>
    </>
  );
}

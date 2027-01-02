export const refreshMs = 30_000;
const maxAgeMs = 45_000;

type Report = {
  lat: number;
  lon: number;
  alt_baro: number | "ground";
  flight?: string;
  t?: string;
  hex: string;
  gs?: number;
  track?: number;
  seen_pos: number;
};

export type Feed = { now: number; ac: Report[] } | { retryAfter: number };

export function airborne(feed: { now: number; ac: Report[] }, now: number) {
  if (
    !Number.isFinite(feed.now) ||
    Math.abs(now - feed.now) > maxAgeMs ||
    !Array.isArray(feed.ac)
  )
    throw new Error("Invalid flight snapshot");
  return feed.ac.flatMap((a) => {
    if (
      !a ||
      typeof a.alt_baro !== "number" ||
      !Number.isFinite(a.alt_baro) ||
      !Number.isFinite(a.lat) ||
      Math.abs(a.lat) > 85 ||
      !Number.isFinite(a.lon) ||
      Math.abs(a.lon) > 180 ||
      typeof a.hex !== "string" ||
      !Number.isFinite(a.seen_pos) ||
      a.seen_pos < 0 ||
      a.seen_pos > 15
    )
      return [];
    const track = a.track;
    const moving = typeof track === "number" && track >= 0 && track <= 360;
    const radians = moving ? (track * Math.PI) / 180 : 0;
    const groundSpeed =
      typeof a.gs === "number" && a.gs >= 0 && a.gs < 900 ? a.gs : null;
    const speed = moving ? (groundSpeed ?? 0) : 0;
    const callsign =
      typeof a.flight === "string" ? a.flight.trim().toUpperCase() : "";
    // Ground speed in knots. Over a single refresh interval a local tangent
    // is enough to carry an approaching flight through a street-level view.
    return [
      {
        id: a.hex,
        name: callsign.slice(0, 12) || a.hex.toUpperCase(),
        callsign: /^[A-Z0-9]{3,8}$/.test(callsign) ? callsign : null,
        aircraftType: typeof a.t === "string" ? a.t.trim().slice(0, 8) : "",
        groundSpeed,
        altitude: a.alt_baro,
        time: feed.now - a.seen_pos * 1000,
        lat: a.lat,
        lng: a.lon,
        speed,
        moving,
        north: Math.cos(radians) / 60,
        east: Math.sin(radians) / (60 * Math.cos((a.lat * Math.PI) / 180)),
      },
    ];
  });
}

export type Aircraft = ReturnType<typeof airborne>[number];

export function projectFlight(
  a: Aircraft,
  now: number,
  animate: boolean,
  project: (point: [number, number]) => { x: number; y: number },
  width: number,
  height: number,
) {
  const age = Math.max(0, now - a.time);
  if (age > maxAgeMs) return;
  const distance = animate ? (a.speed * age) / 3_600_000 : 0;
  const lng = a.lng + distance * a.east;
  const lat = a.lat + distance * a.north;
  const { x, y } = project([lng, lat]);
  if (!(x >= 0 && x < width && y >= 0 && y < height)) return;
  // Project a second point to account for perspective as the camera orbits.
  const next = project([lng + a.east * 0.01, lat + a.north * 0.01]);
  const angle = Math.atan2(next.x - x, y - next.y);
  return { x, y, angle };
}

type Fix = Pick<Aircraft, "lat" | "lng" | "time">;
export type FlightTrack = Aircraft & { history: Fix[] };

// Keep only consecutive reports for this layer's lifetime. Reproject these
// geographic fixes on each draw so orbiting the camera never draws a trail.
export function trackFlights(
  planes: Aircraft[],
  previous: FlightTrack[],
): FlightTrack[] {
  const byId = new Map(previous.map((p) => [p.id, p]));
  return planes.map((plane) => {
    const last = byId.get(plane.id);
    const history: Fix[] = [];
    if (last && plane.time >= last.time && plane.time - last.time <= maxAgeMs) {
      const { lat, lng, time } = last;
      if (plane.time > time) history.push({ lat, lng, time });
      history.push(
        ...last.history.filter((fix) => plane.time - fix.time <= 3 * refreshMs),
      );
    }
    return { ...plane, history: history.slice(0, 3) };
  });
}

type Point = { x: number; y: number };

export function flightTrail(
  plane: FlightTrack,
  center: Point,
  size: number,
  project: (point: [number, number]) => Point,
) {
  const dots: Point[] = [];
  if (!plane.moving || !plane.speed) return dots;

  const fixes: Pick<Fix, "lng" | "lat">[] = [plane, ...plane.history];
  // Until the second report, estimate one interval from speed and track.
  if (!plane.history.length) {
    const distance = (plane.speed * refreshMs) / 3_600_000;
    fixes.push({
      lng: plane.lng - distance * plane.east,
      lat: plane.lat - distance * plane.north,
    });
  }

  let start = center;
  let offset = size * 0.43 + 5;
  for (const fix of fixes) {
    const end = project([fix.lng, fix.lat]);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (!Number.isFinite(length)) break;
    while (offset <= length) {
      dots.push({
        x: start.x + (dx * offset) / length,
        y: start.y + (dy * offset) / length,
      });
      if (dots.length === 13) return dots;
      offset += 8;
    }
    offset -= length;
    start = end;
  }
  return dots;
}

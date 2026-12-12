import type { maplibregl } from "@/lib/maplibre";
import { BUILDINGS_LAYER, extrusionBeforeId } from "@/lib/map-style";
import { readToken } from "@/lib/theme";

export const HIGHLIGHT_SOURCE = "vox-highlight-source";
export const HIGHLIGHT_LAYER = "vox-highlight-layer";
export function highlightColor() {
  return document.documentElement.dataset.theme === "light" ? readToken("sky") : "#60a5fa";
}

export function highlightOpacity() {
  return document.documentElement.dataset.theme === "light" ? 1 : 0.75;
}

function ensureHighlightLayer(map: maplibregl.Map) {
  if (!map.getSource(HIGHLIGHT_SOURCE)) {
    map.addSource(HIGHLIGHT_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (map.getLayer(HIGHLIGHT_LAYER)) return;
  const beforeId = extrusionBeforeId(map);
  map.addLayer(
    {
      id: HIGHLIGHT_LAYER,
      source: HIGHLIGHT_SOURCE,
      type: "fill-extrusion",
      paint: {
        "fill-extrusion-color": highlightColor(),
        "fill-extrusion-height": [
          "interpolate",
          ["linear"],
          ["zoom"],
          14,
          0,
          14.2,
          ["coalesce", ["get", "render_height"], ["get", "height"], 12],
        ],
        "fill-extrusion-base": [
          "coalesce",
          ["get", "render_min_height"],
          ["get", "min_height"],
          0,
        ],
        "fill-extrusion-opacity": highlightOpacity(),
        "fill-extrusion-vertical-gradient": false,
      },
    },
    beforeId,
  );
}

export function outerRings(g: GeoJSON.Geometry | undefined): number[][][] {
  if (g?.type === "Polygon") return [g.coordinates[0]];
  if (g?.type === "MultiPolygon") return g.coordinates.map((p) => p[0]);
  return [];
}

export function pointInRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

function footprintAt(
  map: maplibregl.Map,
  lng: number,
  lat: number,
): { feature: GeoJSON.Feature; anchor: [number, number] } | null {
  // GPS is often a few metres off (lands on the road), so search a wide box
  // and take the building containing the point, else the nearest one.
  const point = map.project([lng, lat]);
  const hits = map.queryRenderedFeatures(
    [
      [point.x - 80, point.y - 80],
      [point.x + 80, point.y + 80],
    ],
    { layers: [BUILDINGS_LAYER] },
  );
  // Tiles merge same-height buildings into one MultiPolygon, so pick the
  // single ring (one building), not the whole feature.
  let building: maplibregl.MapGeoJSONFeature | null = null;
  let buildingRing: number[][] | null = null;
  let best = Infinity;
  for (const f of hits) {
    for (const ring of outerRings(f.geometry)) {
      const d = pointInRing(lng, lat, ring)
        ? -1
        : Math.min(...ring.map(([x, y]) => (x - lng) ** 2 + (y - lat) ** 2));
      if (d < best) {
        best = d;
        building = f;
        buildingRing = ring;
      }
    }
  }
  if (!building || !buildingRing) return null;
  // Overlapping extrusions z-fight, so grow the highlight ~3% and lift it 1m.
  const props = building.properties ?? {};
  const h = Number(props.render_height ?? props.height ?? 12) + 1;
  const cx = buildingRing.reduce((a, [x]) => a + x, 0) / buildingRing.length;
  const cy = buildingRing.reduce((a, [, y]) => a + y, 0) / buildingRing.length;
  return {
    anchor: [cx, cy],
    feature: {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          buildingRing.map(([x, y]) => [
            cx + (x - cx) * 1.03,
            cy + (y - cy) * 1.03,
          ]),
        ],
      },
      properties: { ...props, render_height: h, height: h },
    },
  };
}

export function setHighlights(
  map: maplibregl.Map,
  points: [number, number][],
): ({ anchor: [number, number]; height: number } | null)[] {
  if (!map.getLayer(BUILDINGS_LAYER)) return points.map(() => null);
  ensureHighlightLayer(map);
  const hits = points.map(([lng, lat]) => footprintAt(map, lng, lat));
  const features = hits
    .map((h) => h?.feature)
    .filter((f): f is GeoJSON.Feature => !!f);
  (
    map.getSource(HIGHLIGHT_SOURCE) as maplibregl.GeoJSONSource | undefined
  )?.setData({ type: "FeatureCollection", features });
  return hits.map((h) =>
    h
      ? {
          anchor: h.anchor,
          height: Number(h.feature.properties?.render_height ?? 12),
        }
      : null,
  );
}

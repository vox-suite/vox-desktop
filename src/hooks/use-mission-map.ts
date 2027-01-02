import { useEffect, useRef, useState, type RefObject } from "react";
import { resolveDeviceLocation } from "@/lib/location";
import { applySceneTheme, createSceneLayer } from "@/lib/map-scene";
import { subscribeMapScene } from "@/lib/scene-source";
import { ensure3dBuildings, ensureMissionControlLook } from "@/lib/map-style";
import { maplibregl, workerReady } from "@/lib/maplibre";
import { useTheme, useAccent } from "@/lib/theme";

const FALLBACK = { lng: 80.2707, lat: 13.0827 };
const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const VIEW_PAD_DEG = 0.01; // ~1.1km box — keeps pan near home
const POS_CACHE_KEY = "vox-map-pos";
const MAP_ZOOM = 16;
const MAP_PITCH = 62;
const ORBIT_DEGREES_PER_SECOND = 4;
const ORBIT_FPS = 24;

function setHomeBounds(map: maplibregl.Map, lng: number, lat: number) {
  map.setMaxBounds([
    [lng - VIEW_PAD_DEG, lat - VIEW_PAD_DEG],
    [lng + VIEW_PAD_DEG, lat + VIEW_PAD_DEG],
  ]);
  map.setMinZoom(15.6);
  map.setMaxZoom(18);
}

export function useMissionMap({
  callActive,
  voxSpeaking,
  foreground,
}: {
  callActive: boolean;
  voxSpeaking: boolean;
  foreground: boolean;
}): {
  mapNode: RefObject<HTMLDivElement | null>;
  mapReady: boolean;
  flightMap: maplibregl.Map | null;
  flightsEnabled: boolean;
  toggleFlights: () => void;
  mapError: string;
  adjustView: (change: number) => void;
} {
  const foregroundRef = useRef(foreground);
  const markerState = useRef({ callActive, voxSpeaking });
  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const userLngLat = useRef<[number, number] | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [flightMap, setFlightMap] = useState<maplibregl.Map | null>(null);
  const [flightsEnabled, setFlightsEnabled] = useState(false);
  const [mapError, setMapError] = useState("");
  const sceneActive = useRef(false);
  const sceneLayerRef = useRef<ReturnType<typeof createSceneLayer> | null>(
    null,
  );
  const unsubScene = useRef<(() => void) | null>(null);
  const theme = useTheme();
  const accent = useAccent();

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      foregroundRef.current = foreground && !motion.matches;
    };
    update();
    motion.addEventListener("change", update);
    markerState.current = { callActive, voxSpeaking };
    const element = markerRef.current?.getElement();
    element?.classList.toggle("vox-hud-marker--active", callActive);
    element?.classList.toggle(
      "vox-hud-marker--speaking",
      foreground && voxSpeaking,
    );
    return () => motion.removeEventListener("change", update);
  }, [callActive, foreground, voxSpeaking]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !foreground) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    const syncOrbit = () => {
      window.clearInterval(timer);
      if (motion.matches || document.hidden) return;
      let last = performance.now();
      timer = window.setInterval(() => {
        const now = performance.now();
        const elapsed = Math.min(now - last, 100) / 1000;
        last = now;
        if (sceneActive.current || map.isMoving() || !foregroundRef.current)
          return;
        const speed = markerState.current.callActive ? 0.35 : 1;
        map.setBearing(
          map.getBearing() + elapsed * ORBIT_DEGREES_PER_SECOND * speed,
        );
      }, 1000 / ORBIT_FPS);
    };
    syncOrbit();
    motion.addEventListener("change", syncOrbit);
    document.addEventListener("visibilitychange", syncOrbit);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", syncOrbit);
      document.removeEventListener("visibilitychange", syncOrbit);
    };
  }, [foreground, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    ensureMissionControlLook(map);
    applySceneTheme(map);
  }, [theme, accent, mapReady]);

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return;

    // Worker blob must be set before creating the Map instance.
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void workerReady.then(() => {
      if (!disposed) cleanup = init();
    });
    return () => {
      disposed = true;
      cleanup?.();
    };

    function init() {
      if (!mapNode.current || mapRef.current) return;

      const container = mapNode.current;
      container.dataset.ready = "false";

      type CachedPos = { lng: number; lat: number };
      let cachedPos: CachedPos | null = null;
      try {
        cachedPos = JSON.parse(
          localStorage.getItem(POS_CACHE_KEY) ?? "null",
        ) as CachedPos | null;
      } catch {
        /* ignore */
      }
      const initialCenter: [number, number] = cachedPos
        ? [cachedPos.lng, cachedPos.lat]
        : [FALLBACK.lng, FALLBACK.lat];

      const map = new maplibregl.Map({
        container,
        style: STYLE_URL,
        center: initialCenter,
        zoom: MAP_ZOOM,
        pitch: MAP_PITCH,
        bearing: -28,
        attributionControl: false,
        interactive: false,
        trackResize: false,
        maxPitch: 70,
        minPitch: 45,
        // Helps WebGL composite correctly over Tauri's transparent window.
        canvasContextAttributes: { alpha: false, antialias: true },
      } as maplibregl.MapOptions);
      mapRef.current = map;
      setHomeBounds(
        map,
        cachedPos?.lng ?? FALLBACK.lng,
        cachedPos?.lat ?? FALLBACK.lat,
      );

      const el = document.createElement("div");
      el.className = "vox-hud-marker";
      el.classList.toggle(
        "vox-hud-marker--active",
        markerState.current.callActive,
      );
      el.classList.toggle(
        "vox-hud-marker--speaking",
        foregroundRef.current && markerState.current.voxSpeaking,
      );
      el.style.visibility = "hidden";
      const pin = document.createElement("span");
      pin.className = "vox-hud-marker__pin";
      const stem = document.createElement("span");
      stem.className = "vox-hud-marker__stem";
      const label = document.createElement("span");
      label.className = "vox-hud-marker__label";
      el.append(pin, stem, label);
      const marker = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
        subpixelPositioning: true,
      })
        .setLngLat(initialCenter)
        .addTo(map);
      markerRef.current = marker;
      let roofHeight = 0;
      const placeOnRoof = (matrix: ArrayLike<number>) => {
        const anchor = marker.getLngLat();
        const ground = map.project(anchor);
        const point = maplibregl.MercatorCoordinate.fromLngLat(
          anchor,
          roofHeight,
        );
        const w =
          matrix[3] * point.x +
          matrix[7] * point.y +
          matrix[11] * point.z +
          matrix[15];
        if (!w) return;
        const x =
          (matrix[0] * point.x +
            matrix[4] * point.y +
            matrix[8] * point.z +
            matrix[12]) /
          w;
        const y =
          (matrix[1] * point.x +
            matrix[5] * point.y +
            matrix[9] * point.z +
            matrix[13]) /
          w;
        marker.setOffset([
          ((x + 1) * container.clientWidth) / 2 - ground.x,
          ((1 - y) * container.clientHeight) / 2 - ground.y,
        ]);
      };

      const resize = () => {
        if (disposed) return;
        try {
          map.resize(undefined, false);
          map.redraw();
        } catch {
          /* map may be removed */
        }
      };

      // ResizeObserver runs after layout and before paint. Resize and redraw
      // together here, without the built-in 50ms throttle or another rAF delay.
      let lastWidth = container.clientWidth;
      let lastHeight = container.clientHeight;
      const resizeObserver = new ResizeObserver(() => {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (!width || !height || (width === lastWidth && height === lastHeight))
          return;
        lastWidth = width;
        lastHeight = height;
        resize();
      });
      resizeObserver.observe(container);
      let resizeTimers: number[] = [];

      const applyPosition = (lng: number, lat: number) => {
        userLngLat.current = [lng, lat];
        marker.setLngLat([lng, lat]);
        el.style.visibility = "visible";
        try {
          localStorage.setItem(POS_CACHE_KEY, JSON.stringify({ lng, lat }));
        } catch {
          /* ignore */
        }
        if (!sceneActive.current) setHomeBounds(map, lng, lat);
        resize();

        map.easeTo({
          center: [lng, lat],
          zoom: MAP_ZOOM,
          pitch: MAP_PITCH,
          bearing: map.getBearing(),
          duration: foregroundRef.current ? 1800 : 0,
        });

        sceneLayerRef.current?.setHome([lng, lat]);
        const ready = () => {
          if (!disposed && !sceneActive.current) setFlightMap(map);
        };
        if (map.isMoving()) map.once("moveend", ready);
        else ready();
      };

      const runLocate = async () => {
        const loc = await resolveDeviceLocation();
        if (disposed || !container.isConnected || loc.source === "default")
          return;
        label.textContent = loc.city || "Your location";
        applyPosition(loc.lng, loc.lat);
      };

      // Style paint must be themed before its first tile frame, not only after
      // the load event (which is emitted after a dark frame can be painted).
      map.on("style.load", () => ensureMissionControlLook(map));
      map.on("load", () => {
        ensureMissionControlLook(map);
        ensure3dBuildings(map);
        map.addLayer({
          id: "vox-marker-roof-projection",
          type: "custom",
          renderingMode: "3d",
          render: (_gl, parameters) =>
            placeOnRoof(parameters.defaultProjectionData.mainMatrix),
        });
        const layer = createSceneLayer(map, {
          shouldAnimate: () => foregroundRef.current,
          onHomeAnchor: (anchor, height) => {
            roofHeight = height;
            marker.setLngLat(anchor);
            userLngLat.current = anchor;
          },
          onActiveChange: (active) => {
            sceneActive.current = active;
            const home = userLngLat.current;
            if (active) {
              setFlightMap(null);
              setFlightsEnabled(false);
              map.setMaxBounds(null);
              map.setMinZoom(10);
              map.setMaxZoom(19);
            } else if (home) {
              setFlightMap(map);
              setHomeBounds(map, home[0], home[1]);
              map.easeTo({
                center: home,
                zoom: MAP_ZOOM,
                pitch: MAP_PITCH,
                duration: foregroundRef.current ? 1800 : 0,
              });
            }
          },
        });
        sceneLayerRef.current = layer;
        if (userLngLat.current) layer.setHome(userLngLat.current);
        unsubScene.current = subscribeMapScene(layer.apply);
        resize();
        resizeTimers = [
          window.setTimeout(resize, 100),
          window.setTimeout(resize, 500),
        ];
        map.once("render", () => {
          if (!disposed) {
            container.dataset.ready = "true";
            setMapReady(true);
          }
        });
        map.triggerRepaint();
        void runLocate();
      });

      map.on("error", (e: { error?: { message?: string } }) => {
        const msg = e.error?.message ?? "Map failed to load";
        if (/worker/i.test(msg) || /failed to fetch|load/i.test(msg)) {
          setMapError(msg);
        }
      });

      return () => {
        resizeObserver.disconnect();
        resizeTimers.forEach((timer) => window.clearTimeout(timer));
        unsubScene.current?.();
        unsubScene.current = null;
        sceneLayerRef.current?.destroy();
        sceneLayerRef.current = null;
        marker.remove();
        markerRef.current = null;
        map.remove();
        mapRef.current = null;
      };
    } // end init
  }, []);

  function toggleFlights() {
    const home = userLngLat.current;
    if (!flightMap || !home || sceneActive.current) return;
    if (flightsEnabled) {
      flightMap.stop();
      setHomeBounds(flightMap, home[0], home[1]);
      if (flightMap.getPitch() !== MAP_PITCH) adjustView(0);
    } else {
      // Keep the current street view, but allow zooming out to see incoming traffic.
      flightMap.setMaxBounds(null);
      flightMap.setMinZoom(11);
    }
    setFlightsEnabled(!flightsEnabled);
  }

  function adjustView(change: number) {
    const map = mapRef.current;
    if (!map) return;
    const duration = foregroundRef.current ? 300 : 0;
    if (change) {
      const step =
        flightsEnabled && map.getZoom() <= MAP_ZOOM ? change * 3 : change;
      const zoom = Math.min(
        map.getMaxZoom(),
        Math.max(map.getMinZoom(), map.getZoom() + step),
      );
      map.easeTo({
        zoom,
        ...(flightsEnabled && { pitch: zoom < 15 ? 45 : MAP_PITCH }),
        duration,
      });
    } else
      map.easeTo({
        center: userLngLat.current ?? markerRef.current?.getLngLat(),
        zoom: MAP_ZOOM,
        pitch: MAP_PITCH,
        bearing: -28,
        duration,
      });
  }

  return {
    adjustView,
    flightMap,
    flightsEnabled,
    toggleFlights,
    mapNode,
    mapReady,
    mapError,
  };
}

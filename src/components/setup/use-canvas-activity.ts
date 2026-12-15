import {
  useCallback,
  useRef,
  useState,
  useEffect,
  type RefObject,
} from "react";
import { subscribeAgentTrace } from "./canvas-activity";
import { spotifyPlaybackEvent, traceSteps } from "./setup-model";

const playbackPulseMs = 650;

export function useCanvasActivity(
  graph: RefObject<HTMLDivElement | null>,
  active: boolean,
  agentId?: string,
) {
  const [lastWrite, setLastWrite] = useState<{ count?: number; at: number }>();
  const [lastDelivery, setLastDelivery] = useState<number>();
  const [deliveryPulse, setDeliveryPulse] = useState<number>();
  const writePulseEnd = useRef(0);
  const onSpotifyWrite = useCallback((count?: number) => {
    if (performance.now() >= writePulseEnd.current)
      writePulseEnd.current = performance.now() + playbackPulseMs;
    setLastWrite({ count, at: Date.now() });
  }, []);

  useEffect(() => {
    const canvas = graph.current;
    if (!active || !canvas) return;
    const timers = new Set<number>();
    let sequence = 0;
    let discoveryEnds = 0;
    let spotifyDeliveryPending = false;
    let spotifyDeliveredAt = 0;
    const eventEmissions = new Map<string, number>();
    const interval = 170;
    const highlightDuration = 540;
    const schedule = (callback: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        callback();
      }, delay);
      timers.add(timer);
    };
    const traceTarget = (id: string) =>
      canvas.querySelector(`[data-trace-target="${CSS.escape(id)}"]`);
    const unsubscribe = subscribeAgentTrace((trace) => {
      if (!agentId && trace.phase !== "connector_event") return;
      const now = performance.now();
      let delay =
        trace.phase === "invoke" && trace.fromAgent !== false
          ? Math.max(0, discoveryEnds - now)
          : 0;
      const steps = traceSteps(trace, agentId ?? "");
      const spotifyDelivery =
        trace.phase === "connector_event" &&
        trace.module === "spotify" &&
        trace.capability === spotifyPlaybackEvent &&
        trace.listener === "timeline";
      if (spotifyDelivery) {
        if (!traceTarget(steps[1])) return;
        spotifyDeliveredAt = Date.now();
        if (spotifyDeliveryPending) return;
        // The storage and delivery events have independent identities.
        // Keep the visual stages in order when they arrive in the same batch.
        spotifyDeliveryPending = true;
        delay = Math.max(0, writePulseEnd.current - now);
      }
      if (trace.phase === "discover")
        discoveryEnds = now + highlightDuration + 50;
      if (trace.phase === "connector_event") {
        const key = `${trace.module}:${trace.capability}`;
        if (trace.listener) {
          delay = Math.max(delay, (eventEmissions.get(key) ?? now) - now);
        } else {
          eventEmissions.set(key, now + interval);
        }
      }
      function playStep(index: number) {
        const target = traceTarget(steps[index]);
        const isDeliveryStep = spotifyDelivery && index === 1;
        if (isDeliveryStep && target) setDeliveryPulse(spotifyDeliveredAt);
        if (target) {
          const pulse = String(++sequence);
          target.setAttribute("data-trace-pulse", pulse);
          schedule(
            () => {
              if (target.getAttribute("data-trace-pulse") === pulse)
                target.removeAttribute("data-trace-pulse");
            },
            isDeliveryStep ? playbackPulseMs : highlightDuration,
          );
        }
        if (index + 1 < steps.length) {
          schedule(
            () => playStep(index + 1),
            isDeliveryStep ? playbackPulseMs : interval,
          );
        } else if (spotifyDelivery) {
          if (target) setLastDelivery(spotifyDeliveredAt);
          setDeliveryPulse(undefined);
          spotifyDeliveryPending = false;
        }
      }
      schedule(() => playStep(0), delay);
    });
    return () => {
      unsubscribe();
      setDeliveryPulse(undefined);
      timers.forEach((timer) => window.clearTimeout(timer));
      canvas
        .querySelectorAll("[data-trace-pulse]")
        .forEach((target) => target.removeAttribute("data-trace-pulse"));
    };
  }, [active, agentId, graph]);

  return { lastWrite, lastDelivery, deliveryPulse, onSpotifyWrite };
}

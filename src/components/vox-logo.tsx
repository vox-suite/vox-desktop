import { useEffect, useRef } from "react";
import {
  MODE_FRAMES,
  resolvePreset,
  type OrbTheme,
} from "thinking-orbs";
import { paintFrame } from "thinking-orbs/engine";
import { STATIC_ORB_DOTS } from "@/components/vox-logo-dots";
import { cn } from "@/lib/utils";
import { useTheme } from "@/lib/theme";
import {
  blendOrbWeights,
  orbWeights,
  shapeVoxRibbon,
  VOX_RIBBON_PERIOD,
  type VoxOrbVisualState,
} from "./vox-logo-motion";

export type { VoxOrbVisualState } from "./vox-logo-motion";

const transitionDuration = 0.72;

function VoxOrbSvg({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      className={cn("shrink-0 text-mist", className)}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Vox"
    >
      {STATIC_ORB_DOTS.map(([cx, cy, r, opacity], index) => (
        <circle
          key={index}
          cx={cx}
          cy={cy}
          r={r}
          fill="currentColor"
          opacity={opacity}
        />
      ))}
    </svg>
  );
}

function VoxOrb({
  state,
  size,
  theme,
  speed,
  animateIdle,
  className,
}: {
  state: VoxOrbVisualState;
  size: number;
  theme: OrbTheme;
  speed: number;
  animateIdle: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controls = useRef({ state, speed, animateIdle });
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    controls.current = { state, speed, animateIdle };
    refresh.current();
  }, [state, speed, animateIdle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !context) return;

    const engineSize = size >= 24 ? 64 : 20;
    const {
      mode,
      speed: baseSpeed,
      opts,
    } = resolvePreset("composing", engineSize);
    const draw = MODE_FRAMES[mode];
    const pixels = Math.round(size * Math.min(3, window.devicePixelRatio || 1));
    canvas.width = pixels;
    canvas.height = pixels;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scale = pixels / engineSize;
    const dark = theme !== "light";
    let target = controls.current.state;
    let current = orbWeights(target);
    let from = current;
    let to = current;
    let age = transitionDuration;
    let time = 0;
    let previousTime: number | undefined;
    let frame = 0;
    let visible = true;

    const paint = () => {
      const ribbon = draw(engineSize, time, opts);
      shapeVoxRibbon(ribbon.dots, engineSize, time, current);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, engineSize, engineSize);
      paintFrame(context, ribbon, dark);
    };

    function tick(now: number) {
      const elapsed =
        previousTime === undefined
          ? 0
          : Math.min(0.05, (now - previousTime) / 1000);
      previousTime = now;

      if (target !== controls.current.state) {
        target = controls.current.state;
        from = current;
        to = orbWeights(target);
        age = 0;
      }
      if (age < transitionDuration) {
        age = Math.min(transitionDuration, age + elapsed);
        current = blendOrbWeights(from, to, age / transitionDuration);
      }
      if (
        target !== "idle" ||
        controls.current.animateIdle ||
        age < transitionDuration
      ) {
        time =
          (time + elapsed * baseSpeed * controls.current.speed) %
          VOX_RIBBON_PERIOD;
        frame = requestAnimationFrame(tick);
      } else {
        frame = 0;
      }
      paint();
    }

    function update() {
      if (reduced.matches) {
        cancelAnimationFrame(frame);
        frame = 0;
        previousTime = undefined;
        target = controls.current.state;
        current = orbWeights(target);
        from = current;
        to = current;
        age = transitionDuration;
        time = 0;
        paint();
      } else if (!visible || document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
        previousTime = undefined;
      } else if (!frame) {
        previousTime = undefined;
        frame = requestAnimationFrame(tick);
      }
    }

    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
          });
    observer?.observe(canvas);
    refresh.current = update;
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    paint();
    update();

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      refresh.current = () => {};
      reduced.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [size, theme]);

  return (
    <canvas
      ref={canvasRef}
      className={cn("block shrink-0", className)}
      data-vox-logo-state={state}
      role="img"
      aria-label="Vox"
      style={{ width: size, height: size }}
    />
  );
}

export function VoxLogo({
  animated = false,
  animateIdle = true,
  size = 28,
  theme = "auto",
  state = "idle",
  speed = 1,
  className,
}: {
  animated?: boolean;
  animateIdle?: boolean;
  size?: number;
  theme?: "auto" | "light" | "dark";
  state?: VoxOrbVisualState;
  speed?: number;
  className?: string;
}) {
  const appTheme = useTheme();
  if (!animated && state === "idle") {
    return <VoxOrbSvg size={size} className={className} />;
  }
  return (
    <VoxOrb
      state={state}
      size={size}
      theme={theme === "auto" ? appTheme : theme}
      speed={speed}
      animateIdle={animateIdle}
      className={className}
    />
  );
}

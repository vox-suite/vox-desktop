import { useContext, useEffect, useRef } from "react";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import { useAccent, type Accent } from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  applyOrbTransparency,
  type VoxOrbVisualState,
} from "./vox-logo-motion";

export type { VoxOrbVisualState } from "./vox-logo-motion";

// Animation by Erica Anderson, framed for the Vox Desktop logo.
// https://www.pinterest.com/pin/777433954450520274/
import orbVideo from "@/assets/vox-orb.mp4";
import orbPoster from "@/assets/vox-orb.png";

type OrbFrame = HTMLImageElement | HTMLVideoElement;

function drawOrbSphere(
  context: CanvasRenderingContext2D,
  source: OrbFrame,
  resolution: number,
) {
  const width =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source.naturalWidth;
  const height =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source.naturalHeight;
  const drawHemisphere = () => {
    context.drawImage(
      source,
      width * 0.09,
      height * 0.17,
      width * 0.82,
      height * 0.44,
      0,
      0,
      resolution,
      resolution / 2,
    );
  };

  drawHemisphere();
  context.save();
  context.translate(0, resolution);
  context.scale(1, -1);
  drawHemisphere();
  context.restore();
}

function paintOrb(
  context: CanvasRenderingContext2D,
  source: OrbFrame,
  resolution: number,
  fullOrb: boolean,
  accent: Accent,
) {
  context.clearRect(0, 0, resolution, resolution);
  if (fullOrb) drawOrbSphere(context, source, resolution);
  else context.drawImage(source, 0, 0, resolution, resolution);
  const frame = context.getImageData(0, 0, resolution, resolution);
  applyOrbTransparency(frame.data, accent);
  context.putImageData(frame, 0, 0);
}

const playbackSpeed = { idle: 1, connecting: 1.5, active: 1.15, error: 1 };

export function VoxLogo({
  animated = false,
  animateIdle = true,
  fullOrb = false,
  state = "idle",
  size = 28,
  speed = 1,
  className,
}: {
  animated?: boolean;
  animateIdle?: boolean;
  fullOrb?: boolean;
  state?: VoxOrbVisualState;
  size?: number;
  speed?: number;
  className?: string;
}) {
  const accent = useAccent();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const foreground = useContext(WindowForegroundContext);
  const play =
    foreground &&
    (state === "idle" ? animated && animateIdle : state !== "error");

  useEffect(() => {
    if (videoRef.current)
      videoRef.current.playbackRate = speed * playbackSpeed[state];
  }, [play, speed, state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !context) return;

    const resolution = Math.min(
      288,
      Math.round(size * window.devicePixelRatio),
    );
    canvas.width = resolution;
    canvas.height = resolution;

    const video = videoRef.current;
    const poster = new Image();
    let hasFrame = false;
    poster.onload = () => {
      if (!hasFrame) paintOrb(context, poster, resolution, fullOrb, accent);
    };
    poster.src = orbPoster;

    if (!video?.requestVideoFrameCallback) {
      return () => {
        poster.onload = null;
      };
    }

    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let frameCallback: number | undefined;

    const paintFrame = () => {
      frameCallback = undefined;
      if (video.paused || reducedMotion.matches) return;
      paintOrb(context, video, resolution, fullOrb, accent);
      hasFrame = true;
      frameCallback = video.requestVideoFrameCallback(paintFrame);
    };

    const stopFrames = () => {
      if (frameCallback !== undefined) {
        video.cancelVideoFrameCallback(frameCallback);
        frameCallback = undefined;
      }
    };

    const syncPlayback = () => {
      if (!visible || document.hidden || reducedMotion.matches) {
        video.pause();
        stopFrames();
        if (reducedMotion.matches && poster.naturalWidth) {
          paintOrb(context, poster, resolution, fullOrb, accent);
        }
        return;
      }

      void video
        .play()
        .then(() => {
          if (!video.paused && frameCallback === undefined) {
            frameCallback = video.requestVideoFrameCallback(paintFrame);
          }
        })
        .catch(() => {});
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncPlayback();
    });

    observer.observe(canvas);
    reducedMotion.addEventListener("change", syncPlayback);
    document.addEventListener("visibilitychange", syncPlayback);

    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener("change", syncPlayback);
      document.removeEventListener("visibilitychange", syncPlayback);
      poster.onload = null;
      video.pause();
      stopFrames();
    };
  }, [accent, fullOrb, play, size]);

  return (
    <span
      className={cn(
        "relative inline-block shrink-0 align-middle",
        fullOrb && "vox-logo-sphere",
        className,
      )}
      style={{ width: size, height: size }}
      role="img"
      aria-label="Vox"
      data-vox-logo-state={state}
    >
      <canvas ref={canvasRef} className="block size-full" aria-hidden="true" />
      {play && (
        <video
          ref={videoRef}
          className="pointer-events-none absolute inset-0 size-full opacity-0"
          src={orbVideo}
          preload="none"
          muted
          playsInline
          loop
          aria-hidden="true"
        />
      )}
    </span>
  );
}

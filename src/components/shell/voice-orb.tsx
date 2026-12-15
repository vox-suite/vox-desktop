import { useContext } from "react";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import type { VoxOrbVisualState } from "../vox-logo-motion";
import "./voice-orb.css";

export function VoiceOrb({
  state,
  speaking,
  muted,
}: {
  state: VoxOrbVisualState;
  speaking: boolean;
  muted: boolean;
}) {
  const foreground = useContext(WindowForegroundContext);
  const phase =
    state === "active"
      ? speaking
        ? "speaking"
        : muted
          ? "muted"
          : "listening"
      : state;
  return (
    <span
      aria-hidden="true"
      className="voice-orb"
      data-phase={phase}
      data-paused={!foreground || phase === "muted" || phase === "error"}
    >
      <span className="voice-orb-core" />
    </span>
  );
}

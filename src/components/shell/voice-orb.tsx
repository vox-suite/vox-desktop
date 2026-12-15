import { useContext } from "react";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import type { VoxOrbVisualState } from "../vox-logo-motion";
import "./voice-orb.css";

type VoiceOrbProps = {
  state: VoxOrbVisualState;
  speaking: boolean;
  muted: boolean;
};

function voicePhase({ state, speaking, muted }: VoiceOrbProps) {
  if (state !== "active") return state;
  if (speaking) return "speaking";
  return muted ? "muted" : "listening";
}

export function VoiceOrb(props: VoiceOrbProps) {
  const foreground = useContext(WindowForegroundContext);
  const phase = voicePhase(props);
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

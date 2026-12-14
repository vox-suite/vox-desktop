import { VoxLogo, type VoxOrbVisualState } from "@/components/vox-logo";
import { cn } from "@/lib/utils";

export function VoxStatusLogo({
  state = "idle",
  animateIdle = false,
  fullOrb = false,
  size = 24,
  className,
}: {
  state?: VoxOrbVisualState;
  animateIdle?: boolean;
  fullOrb?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <VoxLogo
        animated
        animateIdle={animateIdle}
        fullOrb={fullOrb}
        size={size}
        state={state}
      />
    </span>
  );
}

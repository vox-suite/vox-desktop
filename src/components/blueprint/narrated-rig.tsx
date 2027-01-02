import { useMemo } from "react";
import { spokenFocus } from "@/features/blueprint/rig";
import type { Scene } from "@/features/blueprint/scene";
import type { Step } from "@/features/blueprint/document";
import { SpokenNote, type Ink } from "./ink";
import { Whiteboard } from "./whiteboard";
import { VectorScene } from "./vector-scene";

// Keep a single drawing centered during narration, using the same coordinates
// as the scroll view. A gap between clips holds the last pose.
export function NarratedRig({ step, ink }: { step: Step; ink?: Ink }) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rig =
    step.scene?.length === 1 && step.scene[0][0] === "rig"
      ? step.scene[0]
      : undefined;
  const follow = useMemo(
    () =>
      rig && !reduced
        ? spokenFocus(rig, step.note ?? "", ink?.words)
        : undefined,
    [rig, reduced, step.note, ink?.words],
  );
  const focus = follow?.(ink?.elapsed ?? 0);
  const scene = useMemo<Scene | undefined>(() => {
    if (!focus || !rig) return step.scene;
    return [rig[3] ? ["rig", focus, rig[2], rig[3]] : ["rig", focus, rig[2]]];
  }, [focus, rig, step.scene]);
  if (!scene) return null;
  const t = ink ? ink.elapsed / (ink.duration || step.ms || 9000) : 1;
  return (
    <section className="bp-show bp-narrated" aria-label="Narrated drawing">
      <div className="bp-stage" data-art="true">
        <div className="bp-stage-title" aria-live="polite">
          <h2>{step.label}</h2>
        </div>
        <div className="bp-stage-art">
          <Whiteboard step={step} stage>
            <VectorScene
              scene={scene}
              label={step.label}
              progress={t}
              reduced={reduced}
            />
          </Whiteboard>
        </div>
        {step.note && (
          <div className="bp-caption">
            <SpokenNote note={step.note} ink={ink} />
          </div>
        )}
      </div>
    </section>
  );
}

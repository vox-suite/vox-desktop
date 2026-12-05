import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const tones = {
  neutral: "bg-muted text-foreground",
  agent: "bg-coral/10 text-coral",
  routing: "bg-violet/12 text-violet",
  storage: "bg-sky/12 text-sky",
  timeline: "bg-gold/12 text-gold",
  pulse: "bg-teal/12 text-teal",
};

export function IconTile({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: keyof typeof tones }) {
  return (
    <span
      aria-hidden="true"
      data-slot="icon-tile"
      className={cn(
        "inline-grid size-9 shrink-0 place-items-center rounded-md [&>img]:size-5 [&>svg]:size-4",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

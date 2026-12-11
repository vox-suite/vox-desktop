import { useRef, type ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function PanelResizeHandle({
  value,
  min,
  max,
  onResize,
  className,
  ...props
}: Omit<ComponentProps<"div">, "onResize"> & {
  value: number;
  min: number;
  max: number;
  onResize: (width: number) => void;
}) {
  const drag = useRef<{ pointer: number; x: number; width: number }>(null);
  const resize = (width: number) =>
    onResize(Math.min(max, Math.max(min, width)));

  return (
    <div
      {...props}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value} pixels`}
      className={cn(
        "group relative flex touch-none select-none items-center justify-center rounded-sm outline-none active:cursor-col-resize focus-visible:ring-2 focus-visible:ring-ring",
        "cursor-col-resize",
        className,
      )}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointer: event.pointerId,
          x: event.clientX,
          width: value,
        };
      }}
      onPointerMove={(event) => {
        if (drag.current?.pointer === event.pointerId) {
          resize(drag.current.width + drag.current.x - event.clientX);
        }
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 48 : 16;
        const next =
          event.key === "ArrowLeft"
            ? value + step
            : event.key === "ArrowRight"
              ? value - step
              : event.key === "Home"
                ? min
                : event.key === "End"
                  ? max
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        resize(next);
      }}
    >
      <span
        aria-hidden
        className="h-8 w-0.5 rounded-full bg-muted-foreground/50 group-hover:bg-foreground group-focus-visible:bg-foreground"
      />
    </div>
  );
}

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { api, type LocalEvent } from "@/lib/tauri";
import { cn } from "@/lib/utils";

const KIND: Record<LocalEvent["kind"], { glyph: string; tone: string }> = {
  command: { glyph: "$", tone: "text-foreground" },
  output: { glyph: "", tone: "text-muted-foreground" },
  success: { glyph: "✓", tone: "text-foreground" },
  error: { glyph: "✗", tone: "text-destructive" },
  system: { glyph: "→", tone: "text-muted-foreground" },
  status: { glyph: "•", tone: "text-muted-foreground italic" },
};

export function ActivityLogs() {
  const [events, setEvents] = useState<LocalEvent[]>([]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void api
      .getLocalEvents()
      .then((initial) => {
        if (!disposed && initial?.length)
          setEvents((prev) =>
            [
              ...initial.filter(
                (item) => !prev.some((event) => event.id === item.id),
              ),
              ...prev,
            ].slice(-150),
          );
      })
      .catch(() => undefined);
    void listen<LocalEvent>("local-agent-event", (event) => {
      setEvents((prev) => [...prev.slice(-150), event.payload]);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (events.length === 0) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          className="home-activity text-muted-foreground"
          size="sm"
          variant="ghost"
          aria-label="Agent activity"
        >
          <Activity /> <span>Activity</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(90vw,380px)] p-4">
        <h2 className="vox-section-title">Agent activity</h2>
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-auto select-text font-mono text-xs">
          {[...events].reverse().map((ev) => {
            const { glyph, tone } = KIND[ev.kind] ?? KIND.status;
            const text =
              ev.kind === "command" && ev.text.startsWith("$ ")
                ? ev.text.slice(2)
                : ev.text;
            return (
              <div key={ev.id} className="flex items-baseline gap-2">
                <span className="shrink-0 text-muted-foreground">
                  {ev.timestamp}
                </span>
                <span className={cn("min-w-0 flex-1 wrap-anywhere", tone)}>
                  {glyph ? (
                    <span className="mr-1.5 select-none">{glyph}</span>
                  ) : null}
                  {text}
                </span>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

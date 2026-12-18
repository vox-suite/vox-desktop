import { useIsMobile } from "@/hooks/use-mobile";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RotateCw,
} from "lucide-react";
import type { useDateFilter } from "./use-date-filter";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { rangeLabel } from "./spans/range-utils";

export function DateControls({
  filter,
  title,
  allLabel,
  onReload,
  loading,
  onToday,
  recorded,
}: {
  filter: ReturnType<typeof useDateFilter>;
  title: string;
  allLabel?: string;
  onReload?: () => void;
  loading?: boolean;
  onToday?: () => void;
  recorded?: (date: Date) => boolean;
}) {
  const mobile = useIsMobile();
  const { anchor, mode, range, days, today, select, move, pick, custom } =
    filter;
  return (
    <>
      <div className="no-drag flex flex-wrap items-center gap-x-5 gap-y-1">
        {!allLabel && <h1 className="vox-page-title">{title}</h1>}
        <Popover
          onOpenChange={(open) => {
            if (!open && range?.from && !range.to) select("day", range.from);
          }}
        >
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              title="Select date range"
              className="text-reading"
            >
              <CalendarDays aria-hidden />
              {mode === "all"
                ? "All dates"
                : rangeLabel(custom ? "week" : mode, anchor, days)}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="range"
              numberOfMonths={mobile ? 1 : 2}
              today={today}
              max={30}
              resetOnSelect
              modifiers={recorded ? { recorded } : undefined}
              modifiersClassNames={{ recorded: "meeting-day-recorded" }}
              defaultMonth={anchor}
              selected={
                range ??
                (mode === "day" ? { from: anchor, to: anchor } : undefined)
              }
              onSelect={pick}
            />
          </PopoverContent>
        </Popover>
      </div>
      <div className="no-drag flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            onToday?.();
            select("day", today);
          }}
        >
          Today
        </Button>
        {onReload && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onReload}
            disabled={loading}
            title="Refresh"
          >
            <RotateCw
              className={`size-3.5 ${loading ? "motion-safe:animate-spin" : ""}`}
            />
          </Button>
        )}

        <div className="flex h-8 items-center rounded-lg border border-border bg-card p-0.5 shadow-sm">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Previous"
            disabled={mode === "all"}
            onClick={() => move(-1)}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <div className="w-px self-stretch bg-muted" />
          <Button
            variant="ghost"
            size="icon"
            className="size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Next"
            disabled={mode === "all"}
            onClick={() => move(1)}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>

        <Tabs
          value={custom ? "custom" : mode}
          onValueChange={(v) => select(v as typeof mode)}
        >
          <TabsList aria-label={title + " range"}>
            {allLabel && (
              <TabsTrigger value="all" className="px-3 text-[13px]">
                {allLabel}
              </TabsTrigger>
            )}
            <TabsTrigger value="day" className="px-3 text-[13px]">
              Day
            </TabsTrigger>
            <TabsTrigger value="week" className="px-3 text-[13px]">
              Week
            </TabsTrigger>
            <TabsTrigger value="month" className="px-3 text-[13px]">
              Month
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    </>
  );
}

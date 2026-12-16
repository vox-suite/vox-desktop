import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RotateCw,
} from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-container";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { rangeLabel, type ViewMode } from "./range-utils";

export function TimelineHeader({
  anchor,
  days,
  mode,
  onModeChange,
  onPrev,
  onNext,
  onReload,
  onToday,
  loading,
  range,
  onRangeChange,
}: {
  anchor: Date;
  days: Date[];
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onReload: () => void;
  loading: boolean;
  range: DateRange | null;
  onRangeChange: (range: DateRange | null) => void;
}) {
  return (
    <PageHeader className="flex-wrap gap-x-4 gap-y-2">
      <div className="no-drag flex flex-wrap items-center gap-x-5 gap-y-1">
        <h1 className="vox-page-title">Timeline</h1>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              title="Select date range"
              className="text-reading"
            >
              <CalendarDays aria-hidden />
              {rangeLabel(range ? "week" : mode, anchor, days)}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="range"
              numberOfMonths={2}
              defaultMonth={anchor}
              selected={range ?? undefined}
              onSelect={(next) => onRangeChange(next ?? null)}
            />
          </PopoverContent>
        </Popover>
      </div>
      <div className="no-drag flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onToday}>
          Today
        </Button>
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

        <div className="flex h-8 items-center rounded-lg border border-border bg-card p-0.5 shadow-sm">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Previous"
            onClick={onPrev}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <div className="w-px self-stretch bg-muted" />
          <Button
            variant="ghost"
            size="icon"
            className="size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Next"
            onClick={onNext}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>

        <Tabs value={mode} onValueChange={(v) => onModeChange(v as ViewMode)}>
          <TabsList aria-label="Timeline range">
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
    </PageHeader>
  );
}

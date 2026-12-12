import type { ReactNode } from "react";
import { CircleAlert, RefreshCw } from "lucide-react";
import { Button } from "./button";
import { IconTile } from "./icon-tile";
import { Skeleton } from "./skeleton";
import { cn } from "@/lib/utils";

export function WorkspaceState({
  title,
  description,
  artwork,
  onRetry,
  error = false,
  className,
}: {
  title: string;
  description?: string;
  artwork?: ReactNode;
  onRetry?: () => void;
  error?: boolean;
  className?: string;
}) {
  return (
    <div
      role={error ? "alert" : undefined}
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-3 px-4 py-8 text-center",
        className,
      )}
    >
      {artwork ||
        (error && (
          <IconTile className="bg-destructive/10 text-destructive">
            <CircleAlert />
          </IconTile>
        ))}
      <div className="max-w-[32ch] space-y-1">
        <h3 className="wrap-anywhere font-heading text-sm font-semibold">
          {title}
        </h3>
        {description && (
          <p className="wrap-anywhere text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw aria-hidden /> Try again
        </Button>
      )}
    </div>
  );
}

export function StateRows({
  label,
  count = 4,
  className,
}: {
  label: string;
  count?: number;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn("min-w-0 divide-y divide-border", className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className="flex items-center gap-3 px-4 py-3"
        >
          <Skeleton className="size-7 shrink-0 motion-reduce:animate-none" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-2.5 w-3/4 max-w-52 motion-reduce:animate-none" />
            <Skeleton className="h-2 w-2/5 max-w-24 motion-reduce:animate-none" />
          </div>
        </div>
      ))}
    </div>
  );
}

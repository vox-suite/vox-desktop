import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { VoxLogo } from "@/components/vox-logo";

export function AuthLayout({
  title,
  badge,
  description,
  error,
  children,
}: {
  title: string;
  badge: string;
  description: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <main
      data-tauri-drag-region
      className="relative flex h-full w-full flex-col items-center justify-center-safe gap-5 overflow-auto bg-background p-6"
    >
      <VoxLogo
        className="relative"
        size={96}
        animated
        state={error ? "error" : "idle"}
      />
      <div className="relative flex w-full max-w-md flex-col gap-4 text-center">
        <div className="flex flex-col items-center gap-2">
          <h1 className="flex flex-wrap items-center justify-center gap-2 font-heading text-2xl font-semibold tracking-tight">
            {title}
            <Badge
              variant="secondary"
              className="h-auto rounded-full bg-selected px-2 py-1 text-xs font-medium text-action"
            >
              {badge}
            </Badge>
          </h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-col gap-3">
          {children}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      </div>
    </main>
  );
}

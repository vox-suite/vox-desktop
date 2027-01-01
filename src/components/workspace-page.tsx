import type { ComponentProps, ReactNode } from "react";
import { PageContainer, PageHeader } from "./ui/page-container";
import { DateControls } from "./date-controls";
import { cn } from "@/lib/utils";

type Props = ComponentProps<typeof PageContainer> & {
  dates: ComponentProps<typeof DateControls>;
  dateRow?: (controls: ReactNode) => ReactNode;
  leading?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
};

export function WorkspacePage({
  dates,
  dateRow,
  leading,
  summary,
  actions,
  children,
  className,
  ...props
}: Props) {
  const controls = <DateControls {...dates} />;
  return (
    <PageContainer
      data-workspace-page={dates.title}
      className={cn("min-w-0", className)}
      {...props}
    >
      <PageHeader className="flex-wrap gap-2">
        <div className="flex min-w-0 items-center gap-3">
          {leading}
          <div>
            <h1 className="vox-page-title">{dates.title}</h1>
            {summary}
          </div>
        </div>
        {actions}
      </PageHeader>
      <div
        data-workspace-dates
        className="mx-(--vox-page-inset) flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border py-2"
      >
        {dateRow ? dateRow(controls) : controls}
      </div>
      {children}
    </PageContainer>
  );
}

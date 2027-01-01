import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageBody, PageHeader } from "./page-container";
import { Button } from "./button";
import { PanelResizeHandle } from "./panel-resize-handle";
import { useVisiblePanel } from "./panel-visibility";
import "./canvas-panel.css";

const minInspectorWidth = 288;
const maxInspectorWidth = 576;
const defaultInspectorWidth = 360;

export function CanvasWorkbench({
  children,
  panel,
  id,
  resizeLabel,
  widthKey,
  active = true,
  dock = false,
  defaultWidth = defaultInspectorWidth,
}: {
  children: ReactNode;
  panel: ReactNode;
  id: string;
  resizeLabel: string;
  widthKey: string;
  active?: boolean;
  dock?: boolean;
  defaultWidth?: number;
}) {
  useVisiblePanel(active && Boolean(panel));
  const workbench = useRef<HTMLDivElement>(null);
  const [widthLimit, setWidthLimit] = useState(maxInspectorWidth);
  const [preferredWidth, setPreferredWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(widthKey));
      return saved >= minInspectorWidth && saved <= maxInspectorWidth
        ? saved
        : defaultWidth;
    } catch {
      return defaultWidth;
    }
  });
  const inspectorWidth = Math.min(preferredWidth, widthLimit);
  useEffect(() => {
    const element = workbench.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidthLimit(
        Math.max(
          minInspectorWidth,
          Math.min(
            maxInspectorWidth,
            Math.floor(entry.contentRect.width * 0.55),
          ),
        ),
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  function resizeInspector(width: number) {
    setPreferredWidth(width);
    try {
      localStorage.setItem(widthKey, String(width));
    } catch {
      // The selected width still applies for this session.
    }
  }
  return (
    <PageBody
      scroll={false}
      ref={workbench}
      className={dock ? "canvas-workbench canvas-dock" : "canvas-workbench"}
      data-inspecting={Boolean(panel)}
      style={{ "--canvas-panel-width": `${inspectorWidth}px` } as CSSProperties}
    >
      {children}
      {panel && (
        <>
          <PanelResizeHandle
            className="canvas-panel-resize"
            aria-label={resizeLabel}
            aria-controls={id}
            value={inspectorWidth}
            min={minInspectorWidth}
            max={widthLimit}
            onResize={resizeInspector}
          />
          {panel}
        </>
      )}
    </PageBody>
  );
}

export function CanvasPanel({
  id,
  title,
  icon,
  description,
  actions,
  footer,
  onClose,
  children,
  focusOnOpen,
  closeLabel = "Close details",
  alignHeaderIcon = "center",
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  description?: string | null;
  actions?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  focusOnOpen?: boolean;
  closeLabel?: string;
  alignHeaderIcon?: "start" | "center";
}) {
  return (
    <aside
      id={id}
      className="vox-canvas-panel canvas-inspector no-drag"
      aria-labelledby={id + "-title"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <PageHeader className="items-start gap-2 bg-transparent px-4 py-3.5">
        <div
          className={cn(
            "flex min-w-0 gap-2.5",
            alignHeaderIcon === "start" ? "items-start" : "items-center",
          )}
        >
          {icon}
          <div className="min-w-0">
            <h2
              id={id + "-title"}
              className="break-words font-heading text-base font-semibold"
            >
              {title}
            </h2>
            {description && (
              <p className="break-words text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            autoFocus={focusOnOpen}
            aria-label={closeLabel}
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
      </PageHeader>
      <div className="canvas-panel-content">{children}</div>
      {footer && (
        <footer className="shrink-0 border-t border-border px-4 py-3">
          {footer}
        </footer>
      )}
    </aside>
  );
}

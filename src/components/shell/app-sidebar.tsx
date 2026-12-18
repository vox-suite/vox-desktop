import { useRef, useState, useSyncExternalStore } from "react";
import { VoxLogo } from "@/components/vox-logo";
import { meetingLibrary, meetingRecording } from "@/features/meetings/api";
import {
  House,
  Download,
  RotateCw,
  NotebookPen,
  ChevronsUpDown,
  GanttChart,
  ListChecks,
  LogOut,
  Monitor,
  Moon,
  Network,
  Sun,
  Settings,
  Maximize2,
  Minus,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { windowControls } from "@/lib/tauri";
import { useAppUpdate } from "@/hooks/use-app-update";
import {
  setThemePref,
  useTheme,
  useThemePref,
  type ThemePref,
} from "@/lib/theme";
import {
  SidebarVoiceControls,
  type SidebarVoiceProps,
} from "./sidebar-voice-controls";
import { ResizeHandle } from "./resize-handle";
import {
  connectionsTitle,
  isShellTabAvailable,
  type ShellTab,
} from "./shell-tabs";
import "./app-sidebar.css";

const CONTROLS = [
  {
    title: "Close",
    color: "bg-[#ff6159]",
    icon: X,
    action: windowControls.close,
  },
  {
    title: "Minimize",
    color: "bg-[#ffbd2e]",
    icon: Minus,
    action: windowControls.minimize,
  },
  {
    title: "Toggle fullscreen",
    color: "bg-[#28c841]",
    icon: Maximize2,
    action: windowControls.toggleFullscreen,
  },
] as const;

const NAV_ITEMS = [
  {
    id: "agent",
    label: "Home",
    icon: House,
  },
  {
    id: "connections",
    label: connectionsTitle,
    icon: Network,
  },
  {
    id: "timeline",
    label: "Timeline",
    icon: GanttChart,
  },
  {
    id: "meetings",
    label: "Meetings",
    icon: NotebookPen,
  },
  { id: "tasks", label: "Tasks", icon: ListChecks },
] as const satisfies readonly {
  id: ShellTab;
  label: string;
  icon: unknown;
}[];

const THEMES = [
  { pref: "auto", label: "Auto", icon: Monitor },
  { pref: "light", label: "Light", icon: Sun },
  { pref: "dark", label: "Dark", icon: Moon },
] as const satisfies readonly {
  pref: ThemePref;
  label: string;
  icon: unknown;
}[];

const INTERACTIVE = "button, a, input, textarea, select, [role='menuitem']";
const subscribeToNothing = () => () => {};

export function AppSidebar({
  activeTab,
  showWorkspaceFeatures,
  onTabChange,
  accountId,
  accountLabel,
  userName,
  avatarUrl,
  onSignOut,
  voice,
}: {
  activeTab: ShellTab;
  showWorkspaceFeatures: boolean;
  onTabChange: (tab: ShellTab) => void;
  accountId: string;
  accountLabel: string;
  userName?: string | null;
  avatarUrl?: string | null;
  onSignOut: () => void;
  voice: SidebarVoiceProps;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  const dragOrigin = useRef<{ x: number; y: number } | null>(null);
  const [imgError, setImgError] = useState(false);
  const themePref = useThemePref();
  const resolvedTheme = useTheme();
  const appUpdate = useAppUpdate();
  const recorder = showWorkspaceFeatures ? meetingRecording(accountId) : null;
  const library = showWorkspaceFeatures ? meetingLibrary(accountId) : null;
  const needsAttention = useSyncExternalStore(
    library?.subscribe ?? subscribeToNothing,
    () =>
      library
        ?.snapshot()
        .pending.some(
          (item) =>
            item.processing === "retrying_transcription" ||
            item.processing === "failed",
        ),
  );
  const capture = useSyncExternalStore(
    recorder?.subscribe ?? subscribeToNothing,
    () => recorder?.snapshot().status,
  );
  const phase = capture?.phase;
  const recording = phase === "recording" || phase === "stopping";
  const failed = phase === "failed" || needsAttention;
  const indicator = failed
    ? recording
      ? "recording, meeting needs attention"
      : "meeting needs attention"
    : recording
      ? "recording"
      : null;
  const themeIndex = THEMES.findIndex(
    (t) => t.pref === (showWorkspaceFeatures ? themePref : resolvedTheme),
  );
  const theme = THEMES[themeIndex];
  const displayName =
    (userName || accountLabel).replace(/@.*/, "").trim() || "User";
  const initials =
    displayName
      .split(/\s+/)
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "U";

  return (
    <Sidebar
      inline={!isMobile}
      collapsible="icon"
      variant="sidebar"
      onMouseDown={(event) => {
        dragOrigin.current = null;
        if (
          event.button !== 0 ||
          (event.target as HTMLElement).closest(INTERACTIVE)
        )
          return;
        dragOrigin.current = { x: event.clientX, y: event.clientY };
      }}
      onMouseMove={(event) => {
        const origin = dragOrigin.current;
        if (!origin) return;
        if ((event.buttons & 1) === 0) {
          dragOrigin.current = null;
          return;
        }
        if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 5)
          return;
        dragOrigin.current = null;
        void getCurrentWindow()
          .startDragging()
          .catch(() => {});
      }}
      onMouseUp={() => {
        dragOrigin.current = null;
      }}
      onMouseLeave={() => {
        dragOrigin.current = null;
      }}
      className="z-30 p-0 group-data-[side=left]:border-r-0 [&_[data-sidebar=sidebar]]:relative [&_[data-sidebar=sidebar]]:isolate [&_[data-sidebar=sidebar]]:rounded-none"
    >
      <SidebarHeader className="gap-3 px-2 pb-3 pt-1">
        <div className="flex h-6 items-center justify-between group-data-[collapsible=icon]:justify-center">
          <div
            role="group"
            aria-label="Window controls"
            className="group/window-controls flex items-center gap-1 group-data-[collapsible=icon]:hidden"
          >
            {CONTROLS.map(({ title, color, icon: Icon, action }) => (
              <Button
                key={title}
                variant="ghost"
                size="icon-xs"
                title={title}
                aria-label={title}
                className="size-5 rounded-full p-0 hover:bg-ink/10"
                onClick={() => void action()}
              >
                <span
                  className={`grid size-3.5 place-items-center rounded-full text-on-accent ${color}`}
                >
                  <Icon
                    aria-hidden="true"
                    strokeWidth={2.5}
                    className="size-2.5 opacity-0 group-hover/window-controls:opacity-100 group-focus-visible/button:opacity-100"
                  />
                </span>
              </Button>
            ))}
          </div>
          <SidebarTrigger
            title="Toggle sidebar (⌘B)"
            className="size-6 rounded-md text-muted-foreground hover:bg-ink/5 hover:text-foreground"
          />
        </div>
        <div className="flex min-w-0 items-center px-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="flex h-10 min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex shrink-0">
              <VoxLogo
                animated
                speed={0.75}
                size={36}
                className="group-data-[collapsible=icon]:size-7!"
              />
            </span>
            <span className="truncate font-heading text-[22px] leading-none font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
              Vox
            </span>
            <span className="shrink-0 rounded-full border border-ink/10 bg-ink/5 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground group-data-[collapsible=icon]:hidden">
              v{__APP_VERSION__}
            </span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="px-3 pt-2 group-data-[collapsible=icon]:px-2">
          {showWorkspaceFeatures && (
            <SidebarGroupLabel className="mb-2 h-5 px-3 text-xs font-medium text-dim">
              Workspace
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {NAV_ITEMS.filter((item) =>
                isShellTabAvailable(item.id, showWorkspaceFeatures),
              ).map((item) => (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton
                    isActive={activeTab === item.id}
                    aria-current={activeTab === item.id ? "page" : undefined}
                    aria-label={
                      item.id === "meetings" && indicator
                        ? `Meetings, ${indicator}`
                        : undefined
                    }
                    tooltip={item.label}
                    onClick={() => {
                      onTabChange(item.id);
                      if (isMobile) setOpenMobile(false);
                    }}
                    className="vox-sidebar-tab relative h-9 gap-3 rounded-lg px-3 text-sm text-muted-foreground"
                  >
                    <item.icon />
                    <span className="truncate group-data-[collapsible=icon]:sr-only">
                      {item.label}
                    </span>
                    {item.id === "meetings" &&
                      recording &&
                      capture?.mic_gate === "unknown" && (
                        <span
                          className="text-xs text-destructive group-data-[collapsible=icon]:hidden"
                          title="Vox cannot read mute status. Check meeting setup in Settings."
                        >
                          Mic excluded
                        </span>
                      )}
                    {item.id === "meetings" && indicator && (
                      <span
                        aria-hidden="true"
                        data-recording-indicator={
                          failed ? "error" : "recording"
                        }
                        className="relative ml-auto size-1.5 shrink-0 rounded-full bg-success data-[recording-indicator=error]:bg-destructive group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:top-1 group-data-[collapsible=icon]:right-1"
                      >
                        {recording && (
                          <span className="absolute inset-0 rounded-full bg-inherit opacity-70 motion-safe:animate-ping" />
                        )}
                      </span>
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-2 p-3 group-data-[collapsible=icon]:p-2">
        {showWorkspaceFeatures && (
          <>
            <SidebarVoiceControls {...voice} />
            <SidebarSeparator className="mx-0 my-1" />
          </>
        )}
        <SidebarMenu className="gap-1">
          <SidebarMenuItem className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
            <SidebarMenuButton
              tooltip="Settings"
              className="vox-sidebar-tab h-9 gap-3 px-3 text-muted-foreground"
              isActive={activeTab === "settings"}
              aria-current={activeTab === "settings" ? "page" : undefined}
              onClick={() => {
                onTabChange("settings");
                if (isMobile) setOpenMobile(false);
              }}
            >
              <Settings />
              <span>Settings</span>
            </SidebarMenuButton>
            {showWorkspaceFeatures && appUpdate.showNotice && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Vox ${appUpdate.latest} update`}
                    title={appUpdate.message}
                    className="mr-1 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/80 hover:text-background group-data-[collapsible=icon]:mr-0"
                  >
                    {appUpdate.downloaded ? <RotateCw /> : <Download />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="end" className="w-56">
                  <DropdownMenuLabel className="whitespace-normal text-xs text-muted-foreground">
                    {appUpdate.message}
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    disabled={appUpdate.busy}
                    onSelect={(event) => {
                      event.preventDefault();
                      void appUpdate.action();
                    }}
                  >
                    {appUpdate.label}
                  </DropdownMenuItem>
                  {!appUpdate.required && (
                    <DropdownMenuItem
                      disabled={appUpdate.busy}
                      onSelect={appUpdate.ignore}
                    >
                      {appUpdate.downloaded ? "Later" : "Ignore"}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="h-9 min-w-0 gap-3 px-3 text-muted-foreground"
              tooltip={`Theme: ${theme.label}`}
              aria-label={`Theme: ${theme.label}. Change theme`}
              onClick={() =>
                setThemePref(
                  showWorkspaceFeatures
                    ? THEMES[(themeIndex + 1) % THEMES.length].pref
                    : resolvedTheme === "light"
                      ? "dark"
                      : "light",
                )
              }
            >
              <theme.icon />
              <span>Theme: {theme.label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="mt-1 flex items-center gap-1 border-t border-border pt-2 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
          <SidebarMenu className="min-w-0 flex-1 group-data-[collapsible=icon]:flex-none">
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton size="lg" tooltip={displayName}>
                    <Avatar className="size-8">
                      {avatarUrl && !imgError ? (
                        <AvatarImage
                          src={avatarUrl}
                          alt={displayName}
                          referrerPolicy="no-referrer"
                          onError={() => setImgError(true)}
                        />
                      ) : null}
                      <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                    <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                      <span
                        className="truncate font-medium"
                        title={displayName}
                      >
                        {displayName}
                      </span>
                      <span
                        className="truncate text-xs text-muted-foreground"
                        title={accountLabel}
                      >
                        {accountLabel}
                      </span>
                    </div>
                    <ChevronsUpDown className="ml-auto shrink-0" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  side="right"
                  align="end"
                  sideOffset={16}
                  collisionPadding={16}
                  className="w-56 rounded-md border border-line bg-panel/90 p-1.5 shadow-float ring-0 backdrop-blur-[30px]"
                >
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    Vox Desktop · v{__APP_VERSION__}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="rounded-sm"
                    onSelect={() => onTabChange("settings")}
                  >
                    <Settings />
                    Settings
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    className="rounded-sm"
                    onClick={onSignOut}
                  >
                    <LogOut />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </div>
      </SidebarFooter>
      <ResizeHandle />
    </Sidebar>
  );
}

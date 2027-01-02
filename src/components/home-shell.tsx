import { listen } from "@tauri-apps/api/event";
import {
  workspaceCommand,
  type WorkspaceCommand,
} from "@/features/blueprint/open-by-voice";
import { BlueprintWorkspace } from "./blueprint/workspace";
import { KramCapture } from "./kram";
import { useHome } from "@/features/home/use-home";
import { MeetingRecordingUpdates } from "@/components/meetings/recording-controls";
import { meetingLibrary } from "@/features/meetings/api";
import { DesktopActionOverlay } from "@/components/shell/desktop-action-overlay";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useCoreConnectorAccounts } from "@/components/setup/core-connector-accounts";
import {
  PageContainer,
  PageHeader,
  PageBody,
} from "@/components/ui/page-container";
import { ChatWorkbench } from "./shell/sidebar-voice-controls";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { AgentPane } from "@/components/shell/agent-pane";

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import {
  connectionsTitle,
  isShellTabAvailable,
  type ShellTab,
} from "@/components/shell/shell-tabs";
import { UserSettingsPage } from "@/components/user-settings-page";
import { TasksPage } from "@/components/tasks-page";
import { TimelineView } from "@/components/timeline-view";
import {
  useWindowForeground,
  WindowForegroundContext,
} from "@/hooks/use-window-foreground";
import type { Collection } from "@/lib/tauri";
import { PageLoading } from "@/components/ui/page-loading";

const BlueprintPage = lazy(() => import("./blueprint/blueprint-page"));
const loadMeetings = () => import("@/components/meetings/meetings-page");
const MeetingsPage = lazy(() =>
  loadMeetings().then((m) => ({ default: m.MeetingsPage })),
);
const loadConnections = () => import("@/components/setup/setup-canvas");
const SetupCanvas = lazy(loadConnections);
const HomeMissionMap = lazy(
  () => import("@/components/shell/home-mission-map"),
);
export function HomeShell({
  activeTab: requestedTab,
  showWorkspaceFeatures = false,
  onTabChange,
  accountLabel,
  accountId,
  usesSupabase = false,
  userName,
  avatarUrl,
  onSignOut,
  isActive,
  voxSpeaking,
  micLevel,
  callState,
  callError,
  onToggleCall,
}: {
  activeTab: ShellTab;
  showWorkspaceFeatures?: boolean;
  onTabChange: (tab: ShellTab) => void;
  accountLabel: string;
  accountId?: string;
  usesSupabase?: boolean;
  userName?: string | null;
  avatarUrl?: string | null;
  onSignOut: () => void;
  isActive: boolean;
  voxSpeaking: boolean;
  micLevel: number;
  callState: string;
  callError: string;
  onToggleCall: () => void;
  collections: Collection[];
}) {
  const activeTab = isShellTabAvailable(requestedTab, showWorkspaceFeatures)
    ? requestedTab
    : "agent";
  const [blueprintChatOpen, setBlueprintChatOpen] = useState(false);
  const [blueprintHost, setBlueprintHost] = useState<HTMLDivElement | null>(
    null,
  );
  const connectionAccount = accountId ?? accountLabel;
  const [voiceRequest, setVoiceRequest] = useState<WorkspaceCommand>();
  if (voiceRequest && (!isActive || voiceRequest.page !== activeTab))
    setVoiceRequest(undefined);
  const switchWorkspace = useEffectEvent((payload: unknown) => {
    const result = workspaceCommand.safeParse(payload);
    if (
      !result.success ||
      !isActive ||
      !isShellTabAvailable(result.data.page, showWorkspaceFeatures)
    )
      return;
    if (document.querySelector('[role="dialog"][data-state="open"]')) return;
    onTabChange(result.data.page);
    setVoiceRequest(result.data);
  });
  useEffect(() => {
    if (!isActive) return;
    let live = true;
    const remove = listen("vox-workspace", ({ payload }) => {
      if (live) switchWorkspace(payload);
    }).catch(() => undefined);
    return () => {
      live = false;
      void remove.then((off) => off?.());
    };
  }, [isActive, accountId]);
  const inBlueprint = activeTab === "blueprint";
  if (!inBlueprint && blueprintChatOpen) setBlueprintChatOpen(false);
  const connectionsVisible = activeTab === "connections";

  const [openedConnections, setOpenedConnections] =
    useState(connectionsVisible);
  if (connectionsVisible && !openedConnections) setOpenedConnections(true);
  const coreAccounts = useCoreConnectorAccounts(
    accountId ?? accountLabel,
    showWorkspaceFeatures,
    connectionsVisible,
  );
  useEffect(() => {
    if (showWorkspaceFeatures) void loadConnections().catch(() => {});
  }, [showWorkspaceFeatures]);
  const foreground = useWindowForeground();
  const surface = useHome(
    connectionAccount,
    showWorkspaceFeatures,
    activeTab === "agent",
    foreground,
  );
  const openMeeting = (id: string, at?: number) => {
    void meetingLibrary(connectionAccount).select(id, at);
    onTabChange("meetings");
  };
  let body: ReactNode;
  if (activeTab === "agent") {
    body = (
      <AgentPane
        key={connectionAccount}
        name={userName}
        workspace={showWorkspaceFeatures}
        navigate={onTabChange}
        surface={surface}
        speaking={voxSpeaking}
        isActive={isActive}
        callState={callState}
        callError={callError}
        onToggleCall={onToggleCall}
      />
    );
  } else if (activeTab === "blueprint") {
    body = (
      <Suspense fallback={<PageLoadingFrame title="Blueprint" />}>
        <BlueprintPage
          request={voiceRequest}
          activeCall={isActive}
          chatHost={blueprintHost}
          openChat={() => setBlueprintChatOpen(true)}
          closeChat={() => setBlueprintChatOpen(false)}
        />
      </Suspense>
    );
  } else if (activeTab === "tasks") {
    body = (
      <TasksPage
        voiceFocus={voiceRequest}
        key={connectionAccount}
        onOpenMeeting={openMeeting}
      />
    );
  } else if (activeTab === "timeline") {
    body = <TimelineView onOpenMeeting={openMeeting} />;
  } else if (activeTab === "meetings") {
    body = (
      <Suspense fallback={<PageLoadingFrame title="Meetings" />}>
        <MeetingsPage
          key={accountId ?? accountLabel}
          accountId={accountId ?? accountLabel}
          navigation
        />
      </Suspense>
    );
  } else if (activeTab === "settings") {
    body = (
      <UserSettingsPage
        key={accountId ?? accountLabel}
        accountId={connectionAccount}
        accountLabel={accountLabel}
        userName={userName}
        avatarUrl={avatarUrl}
        usesSupabase={usesSupabase}
        showHomeWidgets={showWorkspaceFeatures}
        onSignOut={onSignOut}
      />
    );
  }

  const [chatOpen, setChatOpen] = useState(false);
  const chat = {
    chatOpen: inBlueprint ? blueprintChatOpen : chatOpen,
    toggleChat: () =>
      (inBlueprint ? setBlueprintChatOpen : setChatOpen)((open) => !open),
    isActive,
    speaking: voxSpeaking,
    callState,
    error: callError,
  };

  const shell = (
    <div className="flex h-full min-h-0 flex-col">
      {showWorkspaceFeatures && (
        <MeetingRecordingUpdates accountId={connectionAccount} />
      )}
      {showWorkspaceFeatures && (
        <KramCapture key={connectionAccount} account={connectionAccount} />
      )}
      <SidebarProvider
        mobileMode={
          activeTab === "meetings" || activeTab === "settings"
            ? "drawer"
            : "inline"
        }
        style={
          showWorkspaceFeatures
            ? undefined
            : ({ "--sidebar-width": "12.25rem" } as CSSProperties)
        }
        className="vox-shell relative min-h-0 flex-1 overflow-hidden bg-sidebar"
      >
        <AppSidebar
          activeTab={activeTab}
          showWorkspaceFeatures={showWorkspaceFeatures}
          onTabChange={onTabChange}
          accountId={connectionAccount}
          accountLabel={accountLabel}
          userName={userName}
          avatarUrl={avatarUrl}
          onSignOut={onSignOut}
          voice={{
            ...chat,
            micLevel,
            onToggleCall,
          }}
        />

        <ChatWorkbench
          key={connectionAccount}
          {...chat}
          blueprintHost={inBlueprint ? setBlueprintHost : undefined}
        >
          <SidebarInset
            data-tauri-drag-region
            className={
              activeTab === "connections" ||
              activeTab === "blueprint" ||
              activeTab === "timeline" ||
              activeTab === "tasks"
                ? "vox-canvas-inset"
                : activeTab === "agent"
                  ? "vox-content-frame vox-map-inset pointer-events-none"
                  : "vox-content-frame"
            }
          >
            {activeTab === "agent" && (
              <Suspense fallback={null}>
                <HomeMissionMap
                  callActive={isActive}
                  voxSpeaking={voxSpeaking}
                  foreground={foreground}
                />
              </Suspense>
            )}

            {body}
            {openedConnections && (
              <div hidden={!connectionsVisible} className="min-h-0 flex-1">
                <Suspense
                  fallback={
                    <PageContainer
                      aria-busy="true"
                      className="vox-canvas-panel items-center justify-center bg-surface"
                    >
                      <PageLoading
                        accent="text"
                        label={`Loading ${connectionsTitle}…`}
                      />
                    </PageContainer>
                  }
                >
                  <SetupCanvas
                    onOpenMeeting={openMeeting}
                    key={connectionAccount}
                    active={connectionsVisible}
                    accountId={connectionAccount}
                    coreAccounts={coreAccounts}
                  />
                </Suspense>
              </div>
            )}
            {showWorkspaceFeatures && <DesktopActionOverlay />}
          </SidebarInset>
        </ChatWorkbench>
      </SidebarProvider>
    </div>
  );

  return (
    <WindowForegroundContext.Provider value={foreground}>
      <BlueprintWorkspace
        account={accountId}
        persistent
        activeCall={isActive}
        key={connectionAccount}
        expand={() => onTabChange("blueprint")}
      >
        {shell}
      </BlueprintWorkspace>
    </WindowForegroundContext.Provider>
  );
}

function PageLoadingFrame({ title }: { title: string }) {
  return (
    <PageContainer aria-busy="true" aria-label={`Loading ${title}`}>
      <PageHeader className="py-0">
        <div className="flex items-center gap-3.5">
          <span
            aria-hidden="true"
            className="size-10 animate-pulse rounded-lg bg-muted"
          />
          <div className="leading-tight">
            <h1 className="vox-page-title">{title}</h1>
            <span
              aria-hidden="true"
              className="mt-0.5 block h-4 w-20 animate-pulse rounded-sm bg-muted"
            />
          </div>
        </div>
      </PageHeader>
      <PageBody className="flex items-center justify-center">
        <PageLoading accent="text" label={`Loading ${title.toLowerCase()}…`} />
      </PageBody>
    </PageContainer>
  );
}

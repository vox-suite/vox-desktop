import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  ArrowLeft,
  ChevronUp,
  List,
  Workflow,
  Blocks,
  X,
  Ellipsis,
  Link2,
  Plug,
  Minus,
  Maximize,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  ConnectionMode,
  getViewportForBounds,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useReactFlow,
  type OnNodesChange,
  type OnEdgesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { FoldConnection } from "./fold-connection";
import { MeetingAccessEditor } from "./meeting-access-editor";
import { AgentIdentityEditor } from "./agent-identity-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IconTile } from "@/components/ui/icon-tile";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { WorkspaceState } from "@/components/ui/workspace-state";
import { PageLoading } from "@/components/ui/page-loading";
import { PageContainer } from "@/components/ui/page-container";
import { CanvasWorkbench, CanvasPanel } from "@/components/ui/canvas-panel";
import { connectionsTitle } from "@/components/shell/shell-tabs";
import { useTheme } from "@/lib/theme";
import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import { ConnectionActivity } from "./connection-activity";
import { ConnectionList } from "./connection-list";
import { SetupDial } from "./setup-dial";
import { SetupDither } from "./setup-dither";
import { useCanvasActivity } from "./use-canvas-activity";
import { ModuleIcon, SetupModuleNode, SetupWire } from "./setup-node";
import type { useCoreConnectorAccounts } from "./core-connector-accounts";
import {
  agentDialRadius,
  graphEdges,
  layoutNodes,
  operationLabel,
  readCanvasModules,
  type ModuleDefinition,
  type PermissionEdge,
  type Operation,
  type SetupNode,
  type SetupEdge,
} from "./setup-model";
import "./setup.css";

import { ModuleLibrary, dragType } from "./module-library";
import { LinkDetails } from "./link-details";
import { AgentPrompt } from "./agent-prompt";
import { KramButton } from "../kram";
import { ModuleDetails, ModuleInputs } from "./module-details";

const nodeTypes = { setup: SetupModuleNode };
const edgeTypes = { setup: SetupWire };
const fitOptions = { padding: 0.035, maxZoom: 1.08 };
const inspectorWidthKey = "vox.connections.inspector-width";
const noPermissions: readonly PermissionEdge[] = [];
const noModules: readonly ModuleDefinition[] = [];

type Inspector = { type: "node"; id: string } | { type: "edge"; id: string };

const wireTitles: Record<string, string> = {
  storage: "Record storage",
  invocation: "Tool invocation",
  projection: "Data projection",
  source_read: "Read source data",
  event_delivery: "Event delivery",
  sync_storage: "Sync writes",
};

function wireTitle(kind: string) {
  return Object.hasOwn(wireTitles, kind)
    ? wireTitles[kind]
    : "Module connection";
}

function spotifyPlaybackStatus(
  linked: boolean | undefined,
  enabled: boolean,
  connected: boolean,
  hasRoute: boolean,
) {
  if (!linked) return { ready: false, label: "Account needed" };
  if (!enabled) return { ready: false, label: "Sync disabled" };
  if (!connected) return { ready: false, label: "Stream offline" };
  return { ready: hasRoute, label: hasRoute ? "Live" : "Waiting for a route" };
}

function connectorStatus(
  module: ModuleDefinition,
  snapshot: ReturnType<typeof useCoreConnectorAccounts>["data"],
): SetupNode["data"]["status"] {
  if (!snapshot || module.kind !== "connector") return;
  if (module.id === "fold") return;
  const matches = snapshot.accounts.filter(
    (account) => account.provider === module.id,
  );
  if (matches.some((account) => account.sync_state === "running"))
    return "syncing";
  if (matches.some((account) => account.sync_state === "failed"))
    return "failed";
  if (matches.some((account) => account.sync_state === "paused"))
    return "paused";
  if (matches.length) return "linked";
  return module.available ? "unlinked" : "unavailable";
}

type SetupProps = {
  onOpenMeeting?: (id: string, at?: number) => void;
  accountId: string;
  active: boolean;
  coreAccounts: ReturnType<typeof useCoreConnectorAccounts>;
};

function SetupWorkbench({
  accountId,
  active,
  coreAccounts,
  onOpenMeeting,
}: SetupProps) {
  const key = `vox.setup.v1:${accountId}`;
  const [modules, setModules] = useState(() => readCanvasModules(key));
  const [inspector, setInspector] = useState<Inspector>();
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const addNodeButton = useRef<HTMLButtonElement>(null);
  const { topology } = coreAccounts;
  const permissions =
    topology.status === "ready" ? topology.snapshot.edges : noPermissions;
  const catalog =
    topology.status === "ready" ? topology.snapshot.modules : noModules;
  const linkedAccounts = coreAccounts.data?.accounts;
  const shareableAccounts =
    linkedAccounts?.filter(({ provider }) =>
      catalog.some(
        (module) =>
          module.id === provider &&
          module.available &&
          module.capabilities?.some(
            ({ id, model_access }) =>
              (!module.contract || module.contract.orchestrator.includes(id)) &&
              (model_access === "selected_account" ||
                model_access === "display_selected_account"),
          ),
      ),
    ) ?? [];
  const serverModules = useMemo(
    () =>
      new Set([
        ...catalog
          .filter(({ kind }) => kind !== "connector")
          .map(({ id }) => id),
        ...(linkedAccounts?.map(({ provider }) => provider) ?? []),
        ...permissions.flatMap(({ from, to }) => [from, to]),
      ]),
    [catalog, linkedAccounts, permissions],
  );
  const visibleModules = useMemo(
    () =>
      catalog.filter(({ id }) => serverModules.has(id) || modules.includes(id)),
    [catalog, modules, serverModules],
  );
  const [saveError, setSaveError] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const graph = useRef<HTMLDivElement>(null);
  const [view, setView] = useState("map");
  const foreground = useContext(WindowForegroundContext);
  const {
    getNodes,
    getNodesBounds,
    setViewport,
    viewportInitialized,
    zoomIn,
    zoomOut,
  } = useReactFlow<SetupNode, SetupEdge>();
  const theme = useTheme();
  const activeNodeId = inspector?.type === "node" ? inspector.id : undefined;
  const layout = useMemo(() => layoutNodes(visibleModules), [visibleModules]);
  const routes = useMemo(
    () => graphEdges(layout, permissions),
    [layout, permissions],
  );
  const focus = useMemo(() => {
    if (!inspector) return;
    if (
      inspector.type === "node" &&
      !layout.some(({ id }) => id === inspector.id)
    )
      return;
    const related = routes.filter(({ id, source, target }) =>
      inspector.type === "edge"
        ? id === inspector.id
        : source === inspector.id || target === inspector.id,
    );
    if (inspector.type === "edge" && related.length === 0) return;
    const nodes = new Set(
      related.flatMap(({ source, target }) => [source, target]),
    );
    if (inspector.type === "node") nodes.add(inspector.id);
    return { nodes, edges: new Set(related.map(({ id }) => id)) };
  }, [inspector, layout, routes]);
  const nodes = useMemo(
    () =>
      layout.map((node) => ({
        ...node,
        data: {
          ...node.data,
          status: connectorStatus(
            node.data.module,
            coreAccounts.loadError ? null : coreAccounts.data,
          ),
        },
        selected: node.id === activeNodeId,
        className:
          focus && !focus.nodes.has(node.id) ? "setup-node-muted" : undefined,
      })),
    [layout, activeNodeId, focus, coreAccounts.data, coreAccounts.loadError],
  );
  const wireCounts = useMemo(() => {
    const counts = new Map<Operation, number>();
    for (const edge of routes) {
      for (const operation of edge.data?.operations ?? []) {
        counts.set(operation, (counts.get(operation) ?? 0) + 1);
      }
    }
    return Array.from(counts, ([kind, count]) => ({
      kind,
      label: operationLabel(kind),
      count,
    }));
  }, [routes]);
  const spotifyLinked = linkedAccounts?.some(
    ({ provider }) => provider === "spotify",
  );
  const spotifySyncEnabled =
    catalog.find(({ id }) => id === "spotify")?.contract?.sync_to_database !==
    false;
  const hasWriteRoute = routes.some(
    ({ data }) => data?.playbackFlow === "write",
  );
  const hasDeliveryRoute = routes.some(
    ({ data }) => data?.playbackFlow === "delivery",
  );
  const { ready: playbackReady, label: playbackStatus } = spotifyPlaybackStatus(
    spotifyLinked,
    spotifySyncEnabled,
    coreAccounts.liveConnected,
    hasWriteRoute,
  );
  const chatModule = visibleModules.find(({ setup }) => setup?.kind === "chat");
  const { lastWrite, lastDelivery, deliveryPulse, onSpotifyWrite } =
    useCanvasActivity(graph, active, chatModule?.id);
  const agentCanInvoke = Boolean(
    chatModule?.available &&
    permissions.some(
      ({ from, operations }) =>
        from === chatModule.id && operations.includes("invoke"),
    ),
  );
  const edges = useMemo(
    () =>
      routes.map((edge) => ({
        ...edge,
        className:
          focus && !focus.edges.has(edge.id)
            ? "setup-wire-muted"
            : edge.className,
        selected: inspector?.type === "edge" && edge.id === inspector.id,
        data:
          edge.data?.playbackFlow === "write"
            ? { ...edge.data, onSpotifyWrite }
            : edge.data?.playbackFlow === "delivery"
              ? {
                  ...edge.data,
                  deliveryPulse: active ? deliveryPulse : undefined,
                }
              : edge.data,
      })),
    [routes, inspector, focus, onSpotifyWrite, deliveryPulse, active],
  );
  const selectedNode =
    inspector?.type === "node"
      ? nodes.find((node) => node.id === inspector.id)
      : undefined;
  const selectedEdge =
    inspector?.type === "edge"
      ? edges.find((edge) => edge.id === inspector.id)
      : undefined;
  const inspecting = Boolean(selectedNode || selectedEdge);

  useEffect(() => {
    let error = false;
    try {
      localStorage.setItem(key, JSON.stringify(modules));
    } catch {
      error = true;
    }
    const frame = requestAnimationFrame(() => setSaveError(error));
    return () => cancelAnimationFrame(frame);
  }, [key, modules]);

  const hasSpotify = layout.some(({ id }) => id === "spotify");
  const fitCanvas = useCallback(() => {
    const element = graph.current;
    if (!viewportInitialized || !element?.clientWidth || !element.clientHeight)
      return;
    const bounds = getNodesBounds(getNodes());
    const left = Math.min(bounds.x, -agentDialRadius) - 22;
    const top = Math.min(bounds.y, -agentDialRadius) - 22;
    const viewport = getViewportForBounds(
      {
        x: left,
        y: top,
        width: bounds.x + bounds.width + 22 - left,
        height: Math.max(bounds.y + bounds.height, agentDialRadius) + 22 - top,
      },
      element.clientWidth,
      element.clientHeight,
      0.25,
      fitOptions.maxZoom,
      fitOptions.padding,
    );
    void setViewport(viewport);
  }, [getNodes, getNodesBounds, viewportInitialized, setViewport]);

  useEffect(() => {
    const element = graph.current;
    if (!element || !viewportInitialized) return;
    const frame = requestAnimationFrame(fitCanvas);
    const observer = new ResizeObserver(fitCanvas);
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [fitCanvas, viewportInitialized, layout.length, hasSpotify]);

  const onNodesChange: OnNodesChange<SetupNode> = (changes) => {
    const selected = changes.find(
      (change) => change.type === "select" && change.selected,
    );
    const node =
      selected?.type === "select"
        ? nodes.find((item) => item.id === selected.id)
        : undefined;
    if (node) setInspector({ type: "node", id: node.id });
  };
  const onEdgesChange: OnEdgesChange<SetupEdge> = (changes) => {
    const selected = changes.find(
      (change) => change.type === "select" && change.selected,
    );
    if (selected?.type === "select")
      setInspector({ type: "edge", id: selected.id });
  };

  function clearSelection() {
    setInspector(undefined);
  }

  function closeInspector() {
    clearSelection();
    requestAnimationFrame(() => addNodeButton.current?.focus());
  }

  function select(kind: string) {
    setMarketplaceOpen(false);
    setInspector({ type: "node", id: kind });
  }

  function add(kind: string) {
    const definition = catalog.find(({ id }) => id === kind);
    if (!definition) return;
    select(kind);
    if (modules.includes(kind)) return;
    setModules((current) =>
      current.includes(kind) ? current : [...current, kind],
    );
    setAnnouncement(`${definition.label} added to the canvas.`);
  }

  function remove(module: ModuleDefinition) {
    setModules((current) => current.filter((id) => id !== module.id));
    closeInspector();
    setAnnouncement(`${module.label} removed from the canvas.`);
  }

  function isCanvasDrop(event: DragEvent<HTMLElement>) {
    if (
      event.target instanceof Element &&
      event.target.closest(".setup-marketplace")
    )
      return false;
    if (view !== "map") return false;
    const bounds = graph.current?.getBoundingClientRect();
    return (
      bounds &&
      event.clientX >= bounds.left &&
      event.clientX <= bounds.right &&
      event.clientY >= bounds.top &&
      event.clientY <= bounds.bottom
    );
  }

  function drop(event: DragEvent<HTMLElement>) {
    if (!isCanvasDrop(event)) return;
    event.preventDefault();
    const kind = event.dataTransfer.getData(dragType);
    if (
      catalog.some(
        ({ id, kind: moduleKind }) => id === kind && moduleKind === "connector",
      )
    )
      add(kind);
  }

  const meetingTimeline =
    selectedNode?.id === "meetings"
      ? catalog.find((module) => module.id === "timeline" && module.available)
      : undefined;

  return (
    <PageContainer aria-label={connectionsTitle} className="bg-sidebar">
      {saveError && (
        <p role="status" className="px-4 py-2 text-xs text-destructive">
          Changes could not be saved to this device.
        </p>
      )}
      <CanvasWorkbench
        id="connection-inspector"
        widthKey={inspectorWidthKey}
        defaultWidth={400}
        resizeLabel="Resize connection details"
        panel={
          inspecting && (
            <CanvasPanel
              key={inspector && `${inspector.type}:${inspector.id}`}
              id="connection-inspector"
              title={
                selectedNode
                  ? selectedNode.data.module.label
                  : selectedEdge?.data
                    ? wireTitle(selectedEdge.data.kind)
                    : "Account settings"
              }
              description={selectedNode?.data.module.description}
              alignHeaderIcon={
                selectedNode?.id === "meetings" ? "start" : "center"
              }
              icon={
                selectedNode ? (
                  <ModuleIcon module={selectedNode.data.module} />
                ) : selectedEdge ? (
                  <IconTile>
                    <Link2 />
                  </IconTile>
                ) : null
              }
              actions={
                selectedNode?.data.module.kind === "connector" &&
                !serverModules.has(selectedNode.id) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Node actions"
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => {
                          if (selectedNode) remove(selectedNode.data.module);
                        }}
                      >
                        <Trash2 aria-hidden />
                        Remove from canvas
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )
              }
              onClose={closeInspector}
            >
              {selectedNode?.id === "agent_identity" && (
                <AgentIdentityEditor key={accountId} />
              )}
              {selectedNode?.id === "kram" &&
                selectedNode.data.module.slots.some(
                  (slot) => slot.id === "capture",
                ) && (
                  <div className="grid justify-items-start gap-3 p-4">
                    <p className="text-sm text-muted-foreground">
                      Record a private action. Entries stay out of Timeline and
                      chat.
                    </p>
                    {selectedNode.data.module.available ? (
                      <KramButton />
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Storage needs an Actions public key on Vox Core.
                      </p>
                    )}
                  </div>
                )}
              {selectedNode?.id === "meetings" && (
                <>
                  {meetingTimeline && (
                    <ModuleInputs
                      module={meetingTimeline}
                      catalog={catalog}
                      service={coreAccounts}
                      publisher="meetings"
                    />
                  )}
                  <MeetingAccessEditor key={accountId} />
                </>
              )}
              {selectedNode?.id === "fold" && (
                <FoldConnection
                  key={accountId}
                  available={selectedNode.data.module.available}
                />
              )}
              {selectedNode &&
                !["agent_identity", "meetings", "fold", "kram"].includes(
                  selectedNode.id,
                ) && (
                  <ModuleDetails
                    module={selectedNode.data.module}
                    catalog={catalog}
                    coreAccounts={coreAccounts}
                  />
                )}
              {selectedNode &&
                selectedNode.id === chatModule?.id &&
                agentCanInvoke && (
                  <AgentPrompt
                    onOpenMeeting={onOpenMeeting}
                    label={chatModule.label}
                    sources={shareableAccounts}
                    catalog={catalog}
                  />
                )}
              {selectedNode &&
                selectedNode.id === chatModule?.id &&
                topology.status === "ready" &&
                !agentCanInvoke && (
                  <p className="text-xs text-muted-foreground">
                    Agent dispatch is unavailable.
                  </p>
                )}
              {selectedEdge && (
                <LinkDetails
                  edge={selectedEdge}
                  accounts={coreAccounts.data?.accounts ?? []}
                  onSelect={select}
                />
              )}
            </CanvasPanel>
          )
        }
      >
        <section
          aria-label="Module graph"
          className="vox-canvas-panel setup-graph no-drag"
          data-view={view}
          data-motion={active && foreground}
          data-playback-ready={playbackReady || undefined}
          onDrop={drop}
          onDragOver={(event) => {
            if (
              event.dataTransfer.types.includes(dragType) &&
              isCanvasDrop(event)
            ) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }
          }}
        >
          {topology.status === "loading" && (
            <div className="pointer-events-none absolute inset-0 z-10 flex">
              <PageLoading accent="violet" label="Loading connections…" />
            </div>
          )}
          {topology.status === "unavailable" && (
            <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
              <WorkspaceState
                className="pointer-events-auto"
                error
                title="Connections unavailable"
                description="Vox couldn’t load the modules and permissions for this workspace."
                onRetry={() => void coreAccounts.reload()}
              />
            </div>
          )}
          {topology.status === "ready" && !visibleModules.length && (
            <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
              <WorkspaceState
                artwork={
                  <IconTile>
                    <Blocks />
                  </IconTile>
                }
                title="No modules on the canvas"
                description={
                  catalog.length
                    ? "Add a node to connect a module."
                    : "There are no modules available for this workspace."
                }
              />
            </div>
          )}
          <header className="setup-console-heading">
            <div>
              <h1 className="vox-page-title">{connectionsTitle}</h1>
              {topology.status === "ready" && (
                <p className="setup-topology-status" role="status">
                  {coreAccounts.loadError
                    ? "Accounts unavailable · "
                    : linkedAccounts && (
                        <>
                          {linkedAccounts.length}{" "}
                          {linkedAccounts.length === 1 ? "account" : "accounts"}{" "}
                          ·{" "}
                        </>
                      )}
                  {visibleModules.length}{" "}
                  {visibleModules.length === 1 ? "node" : "nodes"}
                </p>
              )}
            </div>
            <Tabs
              value={view}
              onValueChange={setView}
              className="connection-view-switch"
            >
              <TabsList aria-label="Connection view">
                <TabsTrigger value="map" aria-label="Map">
                  <Workflow />
                  <span>Map</span>
                </TabsTrigger>
                <TabsTrigger value="list" aria-label="List">
                  <List />
                  <span>List</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <Dialog
              open={active && marketplaceOpen}
              onOpenChange={setMarketplaceOpen}
            >
              <DialogTrigger asChild>
                <Button
                  ref={addNodeButton}
                  type="button"
                  variant="outline"
                  className="setup-add-node vox-glass-control bg-muted hover:bg-accent"
                  disabled={topology.status !== "ready"}
                >
                  <Plus aria-hidden /> Add node
                </Button>
              </DialogTrigger>
              {marketplaceOpen && (
                <DialogContent
                  className="setup-marketplace no-drag"
                  overlayClassName="setup-marketplace-overlay"
                  showCloseButton={false}
                  onOpenAutoFocus={(event) => {
                    if (search.current) {
                      event.preventDefault();
                      search.current.focus();
                    }
                  }}
                >
                  <Tabs
                    defaultValue="apps"
                    orientation="vertical"
                    className="setup-marketplace-tabs"
                  >
                    <div className="setup-marketplace-sidebar">
                      <DialogHeader className="setup-marketplace-heading">
                        <DialogClose asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Back to Connections"
                          >
                            <ArrowLeft aria-hidden />
                          </Button>
                        </DialogClose>
                        <DialogTitle>Add a node</DialogTitle>
                        <DialogDescription className="sr-only">
                          Browse app connectors and Vox modules.
                        </DialogDescription>
                      </DialogHeader>
                      <TabsList
                        aria-label="Marketplace categories"
                        className="setup-marketplace-tablist"
                      >
                        <TabsTrigger value="apps">
                          <Plug aria-hidden /> App connectors
                        </TabsTrigger>
                        <TabsTrigger value="vox">
                          <Blocks aria-hidden /> Vox modules
                        </TabsTrigger>
                      </TabsList>
                    </div>
                    <div className="setup-marketplace-search relative">
                      <Search
                        aria-hidden
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        aria-label="Search Marketplace"
                        placeholder="Search…"
                        ref={search}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        className="pl-9 pr-9"
                      />
                      {query && (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          className="absolute top-1/2 right-2 -translate-y-1/2"
                          aria-label="Clear Marketplace search"
                          onClick={() => {
                            setQuery("");
                            search.current?.focus();
                          }}
                        >
                          <X aria-hidden />
                        </Button>
                      )}
                    </div>
                    <TabsContent
                      value="apps"
                      className="setup-marketplace-content"
                    >
                      <ModuleLibrary
                        modules={catalog.filter(
                          ({ kind }) => kind === "connector",
                        )}
                        activeNodeId={activeNodeId}
                        nodes={nodes}
                        query={query}
                        onAdd={add}
                        onSelect={select}
                      />
                    </TabsContent>
                    <TabsContent
                      value="vox"
                      className="setup-marketplace-content"
                    >
                      <ModuleLibrary
                        modules={catalog.filter(
                          ({ kind }) => kind !== "connector",
                        )}
                        activeNodeId={activeNodeId}
                        nodes={nodes}
                        query={query}
                        onAdd={add}
                        onSelect={select}
                      />
                    </TabsContent>
                  </Tabs>
                </DialogContent>
              )}
            </Dialog>
          </header>
          {view === "list" &&
            topology.status === "ready" &&
            nodes.length > 0 && (
              <ConnectionList
                nodes={nodes}
                accounts={coreAccounts.loadError ? [] : (linkedAccounts ?? [])}
                onSelect={select}
              />
            )}
          <div className="connection-map" inert={view === "list"}>
            <SetupDither />
            <ReactFlow<SetupNode, SetupEdge>
              ref={graph}
              aria-label={`${connectionsTitle} canvas`}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              colorMode={theme}
              proOptions={{ hideAttribution: true }}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_event, node) => {
                select(node.id);
              }}
              onEdgeClick={(_event, edge) => {
                if (edge.selectable !== false)
                  setInspector({ type: "edge", id: edge.id });
              }}
              onPaneClick={clearSelection}
              connectionMode={ConnectionMode.Loose}
              nodesConnectable={false}
              nodesDraggable={false}
              edgesReconnectable={false}
              deleteKeyCode={null}
              multiSelectionKeyCode={null}
              minZoom={0.25}
              maxZoom={1.6}
            >
              <ViewportPortal>
                {chatModule && (
                  <SetupDial
                    counts={wireCounts}
                    muted={focus && !focus.nodes.has(chatModule.id)}
                  />
                )}
              </ViewportPortal>
            </ReactFlow>
          </div>
          {topology.status === "ready" && visibleModules.length > 0 && (
            <footer className="connection-footer">
              {view === "map" ? (
                <div
                  role="group"
                  aria-label="Canvas zoom"
                  className="flex items-center gap-0.5"
                >
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Zoom out"
                    aria-label="Zoom out"
                    onClick={() => void zoomOut()}
                  >
                    <Minus />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Zoom in"
                    aria-label="Zoom in"
                    onClick={() => void zoomIn()}
                  >
                    <Plus />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Fit all nodes"
                    aria-label="Fit all nodes"
                    onClick={fitCanvas}
                  >
                    <Maximize />
                  </Button>
                </div>
              ) : null}
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="connection-coverage"
                  >
                    {topology.snapshot.coverage === "partial"
                      ? "Partial permissions view"
                      : "All permissions"}
                    <ChevronUp />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  align="start"
                  className="w-72 space-y-3"
                >
                  <h2 className="vox-section-title">
                    Connections by permission
                  </h2>
                  <ul className="setup-operation-labels">
                    {wireCounts.map(({ kind, label, count }) => (
                      <li key={kind} data-wire={kind} className="text-xs">
                        {label} · {count}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground">
                    Each line can carry more than one permission.
                    {topology.snapshot.coverage === "partial" &&
                      " Only a subset of permissions is visible."}
                  </p>
                </PopoverContent>
              </Popover>
              <ConnectionActivity
                active={active}
                connected={coreAccounts.liveConnected}
                accounts={coreAccounts.loadError ? [] : (linkedAccounts ?? [])}
                modules={visibleModules}
                routes={routes}
                onSelect={select}
              />
            </footer>
          )}
          {topology.status === "ready" && hasSpotify && (
            <aside
              className="sr-only"
              aria-label="Spotify activity"
              data-waiting={(playbackReady && !lastWrite) || undefined}
            >
              <div className="setup-telemetry-heading">
                <span
                  className="setup-stream-dot"
                  data-connected={playbackReady || undefined}
                  aria-hidden
                />
                <div>
                  <h2>Spotify activity</h2>
                  <span>{playbackStatus}</span>
                  {lastWrite && (
                    <span className="setup-source-readout" key={lastWrite.at}>
                      Playback batch received
                    </span>
                  )}
                </div>
              </div>
              <div
                className="setup-telemetry-stage"
                data-stage="write"
                role="status"
              >
                <span>Database</span>
                <strong
                  key={lastWrite?.at}
                  data-received={Boolean(lastWrite) || undefined}
                >
                  {lastWrite
                    ? lastWrite.count === undefined
                      ? "Playback saved"
                      : `${lastWrite.count} playback ${lastWrite.count === 1 ? "record" : "records"} saved`
                    : playbackReady
                      ? "Waiting for a write"
                      : "Awaiting Spotify"}
                </strong>
                {lastWrite && (
                  <>
                    <ActivityTime at={lastWrite.at} />
                    <code className="setup-event-operation">
                      storage.write · playback
                    </code>
                  </>
                )}
              </div>
              <div
                className="setup-telemetry-stage"
                data-stage="delivery"
                role="status"
              >
                <span>Timeline</span>
                <strong
                  key={lastDelivery}
                  data-received={Boolean(lastDelivery) || undefined}
                >
                  {lastDelivery
                    ? "Playback delivered"
                    : hasDeliveryRoute
                      ? "Waiting for delivery"
                      : "Awaiting subscription"}
                </strong>
                {lastDelivery && <ActivityTime at={lastDelivery} />}
              </div>
            </aside>
          )}
        </section>

        <span role="status" className="sr-only">
          {announcement}
        </span>
      </CanvasWorkbench>
    </PageContainer>
  );
}

function ActivityTime({ at }: { at: number }) {
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleTimeString(undefined, { timeStyle: "medium" })}
    </time>
  );
}

export default function SetupCanvas(props: SetupProps) {
  return (
    <ReactFlowProvider>
      <SetupWorkbench key={props.accountId} {...props} />
    </ReactFlowProvider>
  );
}

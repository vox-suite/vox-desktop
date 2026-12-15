import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Blocks,
  X,
  Check,
  Ellipsis,
  Link2,
  LockKeyhole,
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
import { ConnectorActivityPanel } from "./connector-activity-panel";
import { MeetingReferences } from "../meetings/meeting-discovery";
import { MeetingAccessEditor } from "./meeting-access-editor";
import { AgentIdentityEditor } from "./agent-identity-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { IconTile } from "@/components/ui/icon-tile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { WorkspaceState, StateRows } from "@/components/ui/workspace-state";
import { PageLoading } from "@/components/ui/page-loading";
import contextArtwork from "@/assets/context-disconnected.webp";
import { PageContainer } from "@/components/ui/page-container";
import { CanvasWorkbench, CanvasPanel } from "@/components/ui/canvas-panel";
import { connectionsTitle } from "@/components/shell/shell-tabs";
import { useTheme } from "@/lib/theme";
import { SetupDial } from "./setup-dial";
import { SetupDither } from "./setup-dither";
import { subscribeAgentTrace } from "./canvas-activity";
import {
  FunctionIcon,
  ModuleIcon,
  SetupModuleNode,
  SetupWire,
} from "./setup-node";
import {
  askAgent,
  type useCoreConnectorAccounts,
  type CoreAccount,
} from "./core-connector-accounts";
import { CoreAccountPanel } from "./core-account-panel";
import {
  agentDialRadius,
  compatibleExports,
  exportLabel,
  resourceLabel,
  graphEdges,
  layoutNodes,
  moduleFamily,
  operationLabel,
  readCanvasModules,
  spotifyPlaybackEvent,
  traceSteps,
  type ModuleDefinition,
  type PermissionEdge,
  type Operation,
  type SetupNode,
  type SetupEdge,
} from "./setup-model";
import "./setup.css";

const JsonEditor = lazy(() =>
  import("./json-editor").then(({ JsonEditor }) => ({ default: JsonEditor })),
);
const nodeTypes = { setup: SetupModuleNode };
const edgeTypes = { setup: SetupWire };
const fitOptions = { padding: 0.1, maxZoom: 1.08 };
const inspectorWidthKey = "vox.connections.inspector-width";
const dragType = "application/x-vox-setup-node";
const noPermissions: readonly PermissionEdge[] = [];
const noModules: readonly ModuleDefinition[] = [];

type Inspector = { type: "node"; id: string } | { type: "edge"; id: string };

function connectorStatus(
  module: ModuleDefinition,
  snapshot: ReturnType<typeof useCoreConnectorAccounts>["data"],
): SetupNode["data"]["status"] {
  if (!snapshot || module.kind !== "connector") return;
  const matches = snapshot.accounts.filter(
    (account) => account.provider === module.id,
  );
  if (matches.some((account) => account.sync_state === "running"))
    return "syncing";
  if (matches.some((account) => account.sync_state === "failed"))
    return "failed";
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
  const [lastWrite, setLastWrite] = useState<{ count?: number; at: number }>();
  const [lastDelivery, setLastDelivery] = useState<number>();
  const [deliveryPulse, setDeliveryPulse] = useState<number>();
  const writePulseEnd = useRef(0);
  const onSpotifyWrite = useCallback((count?: number) => {
    if (performance.now() >= writePulseEnd.current)
      writePulseEnd.current = performance.now() + 650;
    setLastWrite({ count, at: Date.now() });
  }, []);
  const [announcement, setAnnouncement] = useState("");
  const graph = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLElement>(null);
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
  const playbackReady =
    coreAccounts.liveConnected &&
    spotifyLinked &&
    spotifySyncEnabled &&
    hasWriteRoute;
  const playbackStatus = !spotifyLinked
    ? "Account needed"
    : !spotifySyncEnabled
      ? "Sync disabled"
      : !coreAccounts.liveConnected
        ? "Stream offline"
        : playbackReady
          ? "Live"
          : "Waiting for a route";
  const chatModule = visibleModules.find(({ setup }) => setup?.kind === "chat");
  const agentId = chatModule?.id;
  useEffect(() => {
    const canvas = graph.current;
    if (!active || !canvas) return;
    const timers = new Set<number>();
    let sequence = 0;
    let discoveryEnds = 0;
    let spotifyDeliveryPending = false;
    let spotifyDeliveredAt = 0;
    const eventEmissions = new Map<string, number>();
    const interval = 170;
    const highlightDuration = 540;
    const schedule = (callback: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        callback();
      }, delay);
      timers.add(timer);
    };
    const traceTarget = (id: string) =>
      canvas.querySelector(`[data-trace-target="${CSS.escape(id)}"]`);
    const unsubscribe = subscribeAgentTrace((trace) => {
      if (!agentId && trace.phase !== "connector_event") return;
      const now = performance.now();
      let delay =
        trace.phase === "invoke" && trace.fromAgent !== false
          ? Math.max(0, discoveryEnds - now)
          : 0;
      const steps = traceSteps(trace, agentId ?? "");
      const spotifyDelivery =
        trace.phase === "connector_event" &&
        trace.module === "spotify" &&
        trace.capability === spotifyPlaybackEvent &&
        trace.listener === "timeline";
      if (spotifyDelivery) {
        if (!traceTarget(steps[1])) return;
        spotifyDeliveredAt = Date.now();
        if (spotifyDeliveryPending) return;
        // The storage and delivery events have independent identities.
        // Keep the visual stages in order when they arrive in the same batch.
        spotifyDeliveryPending = true;
        delay = Math.max(0, writePulseEnd.current - now);
      }
      if (trace.phase === "discover")
        discoveryEnds = now + highlightDuration + 50;
      if (trace.phase === "connector_event") {
        const key = `${trace.module}:${trace.capability}`;
        if (trace.listener) {
          delay = Math.max(delay, (eventEmissions.get(key) ?? now) - now);
        } else {
          eventEmissions.set(key, now + interval);
        }
      }
      function playStep(index: number) {
        const target = traceTarget(steps[index]);
        if (spotifyDelivery && index === 1 && target)
          setDeliveryPulse(spotifyDeliveredAt);
        if (target) {
          const pulse = String(++sequence);
          target.setAttribute("data-trace-pulse", pulse);
          schedule(
            () => {
              if (target.getAttribute("data-trace-pulse") === pulse)
                target.removeAttribute("data-trace-pulse");
            },
            spotifyDelivery && index === 1 ? 650 : highlightDuration,
          );
        }
        if (index + 1 < steps.length) {
          schedule(
            () => playStep(index + 1),
            spotifyDelivery && index === 1 ? 650 : interval,
          );
        } else if (spotifyDelivery) {
          if (target) setLastDelivery(spotifyDeliveredAt);
          setDeliveryPulse(undefined);
          spotifyDeliveryPending = false;
        }
      }
      schedule(() => playStep(0), delay);
    });
    return () => {
      unsubscribe();
      setDeliveryPulse(undefined);
      timers.forEach((timer) => window.clearTimeout(timer));
      canvas
        .querySelectorAll("[data-trace-pulse]")
        .forEach((target) => target.removeAttribute("data-trace-pulse"));
    };
  }, [active, agentId]);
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
    const controls = heading.current;
    const topInset = controls ? controls.offsetTop + controls.offsetHeight : 0;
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
      element.clientHeight - topInset,
      0.25,
      fitOptions.maxZoom,
      fitOptions.padding,
    );
    void setViewport({ ...viewport, y: viewport.y + topInset });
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
              {selectedNode &&
                !["agent_identity", "meetings"].includes(selectedNode.id) && (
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
          <header className="setup-console-heading" ref={heading}>
            <div>
              <h1 className="vox-page-title">{connectionsTitle}</h1>
              {topology.status === "ready" && (
                <p className="setup-topology-status" role="status">
                  {topology.snapshot.coverage === "partial"
                    ? "Live permissions · partial coverage"
                    : "Live permissions"}
                </p>
              )}
            </div>
            <Dialog
              open={active && marketplaceOpen}
              onOpenChange={setMarketplaceOpen}
            >
              <DialogTrigger asChild>
                <Button
                  ref={addNodeButton}
                  type="button"
                  className="setup-add-node"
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
                      <Library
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
                      <Library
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
          {topology.status === "ready" && visibleModules.length > 0 && (
            <div
              role="group"
              aria-label="Canvas zoom"
              className="no-drag absolute bottom-4 left-4 z-10 flex items-center gap-0.5 rounded-xl border border-border bg-surface p-1 shadow-sm"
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

function Library({
  modules,
  activeNodeId,
  nodes,
  query,
  onAdd,
  onSelect,
}: {
  modules: ModuleDefinition[];
  activeNodeId?: string;
  nodes: SetupNode[];
  query: string;
  onAdd: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const normalized = query.trim().toLowerCase();
  const matching = modules.filter(({ label, description }) =>
    `${label} ${description}`.toLowerCase().includes(normalized),
  );
  if (!matching.length)
    return (
      <WorkspaceState
        artwork={<IconTile>{normalized ? <Search /> : <Blocks />}</IconTile>}
        title={normalized ? "No matching modules" : "No modules available"}
        description={
          normalized ? "Try a different name or clear the search." : undefined
        }
      />
    );

  return (
    <div className="setup-library-groups">
      {matching.map((module) => {
        const onCanvas = nodes.some((node) => node.id === module.id);
        return (
          <Button
            key={module.id}
            variant="ghost"
            className="setup-library-row"
            data-family={moduleFamily(module)}
            aria-label={`${onCanvas ? "Select" : "Add"} ${module.label}`}
            aria-current={activeNodeId === module.id ? "true" : undefined}
            data-on-canvas={onCanvas}
            draggable={!onCanvas}
            onDragStart={(event) => {
              if (onCanvas) return;
              event.dataTransfer.effectAllowed = "copy";
              event.dataTransfer.setData(dragType, module.id);
            }}
            onClick={() => (onCanvas ? onSelect(module.id) : onAdd(module.id))}
          >
            <ModuleIcon module={module} />
            <span className="setup-library-copy">
              <span className="setup-library-name">{module.label}</span>
              <span className="setup-library-subtitle">
                {module.description}
              </span>
            </span>
            <span className="setup-library-action" aria-hidden>
              {module.kind === "core" ? (
                <LockKeyhole />
              ) : onCanvas ? (
                <Check />
              ) : (
                <Plus />
              )}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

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

function LinkDetails({
  edge,
  accounts,
  onSelect,
}: {
  edge: SetupEdge;
  accounts: CoreAccount[];
  onSelect: (id: string) => void;
}) {
  if (!edge.data) return null;
  const { kind, from, to, rules } = edge.data;
  const syncAccounts = accounts.filter(({ instance_id }) =>
    rules.some((rule) => rule.instance_id === instance_id),
  );
  return (
    <div className="grid gap-4">
      <dl className="setup-link-route" data-wire={kind}>
        {(
          [
            [kind === "source_read" ? "Reader" : "Source", from],
            [kind === "source_read" ? "Data source" : "Destination", to],
          ] as const
        ).map(([label, endpoint]) => (
          <div key={label}>
            {(label === "Destination" || label === "Data source") && (
              <ArrowDown aria-hidden className="setup-link-arrow" />
            )}
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>
              <Button
                variant="ghost"
                className="h-auto w-full justify-start"
                onClick={() => onSelect(endpoint.id)}
              >
                <ModuleIcon module={endpoint} />
                {endpoint.label}
                <ArrowRight aria-hidden className="ml-auto" />
              </Button>
            </dd>
          </div>
        ))}
      </dl>
      <ul className="grid gap-2" aria-label="Effective permissions">
        {rules.map((rule) => {
          const account = syncAccounts.find(
            ({ instance_id }) => instance_id === rule.instance_id,
          );
          return (
            <li
              key={rule.id}
              className="grid gap-2 rounded-md border p-2.5 text-xs"
            >
              <ul
                className="setup-operation-labels"
                aria-label="Allowed operations"
              >
                {rule.operations.map((operation) => (
                  <li key={operation} data-wire={operation}>
                    {operationLabel(operation)}
                  </li>
                ))}
              </ul>
              <dl className="grid gap-1">
                <div>
                  <dt className="text-muted-foreground">Purpose</dt>
                  <dd>{rule.purpose}</dd>
                </div>
                {rule.resource && (
                  <div>
                    <dt className="text-muted-foreground">Resource</dt>
                    <dd className="break-all font-mono">{rule.resource}</dd>
                  </div>
                )}
                {rule.instance_id && (
                  <div>
                    <dt className="text-muted-foreground">Account</dt>
                    <dd className="break-all">
                      {account?.display_name ||
                        account?.account_id ||
                        rule.instance_id}
                    </dd>
                  </div>
                )}
              </dl>
            </li>
          );
        })}
      </ul>
      {syncAccounts.length > 0 && (
        <ul className="grid gap-2" aria-label="Storage activity">
          {syncAccounts.map((account) => (
            <li
              key={account.instance_id}
              className="grid gap-1 rounded-md border p-2.5 text-xs"
            >
              <span className="font-medium">
                {account.display_name || account.account_id}
              </span>
              <span role="status" className="text-muted-foreground">
                {account.sync_state === "running" && "Sync in progress"}
                {account.sync_state === "failed" && "Sync failed"}
                {account.sync_state === "never" && "Waiting for first sync"}
                {account.sync_state === "succeeded" &&
                  `${account.sync_counts?.changed ?? 0} records changed on last sync`}
              </span>
              {account.last_record_change_at && (
                <span className="text-muted-foreground">
                  Last record change{" "}
                  <time dateTime={account.last_record_change_at}>
                    {new Date(account.last_record_change_at).toLocaleString()}
                  </time>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AgentPrompt({
  onOpenMeeting,
  label,
  sources,
  catalog,
}: {
  onOpenMeeting?: (id: string, at?: number) => void;
  label: string;
  sources: readonly CoreAccount[];
  catalog: readonly ModuleDefinition[];
}) {
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState<Awaited<ReturnType<typeof askAgent>>>();
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);
  const [source, setSource] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !message.trim()) return;
    setSending(true);
    setReply(undefined);
    setError(false);
    try {
      const activitySource = sources.find(
        ({ instance_id }) => instance_id === source,
      )?.instance_id;
      setSource("");
      setReply(await askAgent(message.trim(), activitySource));
    } catch {
      setError(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="grid gap-2" onSubmit={(event) => void submit(event)}>
      <label className="grid gap-1 text-xs font-medium">
        Message {label}
        <Textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          maxLength={2_000}
          required
        />
      </label>
      {sources.length > 0 && (
        <label className="grid gap-1 text-xs font-medium">
          Use a source for this message
          <select
            className="min-w-0 rounded-md border bg-background p-2"
            value={source}
            disabled={sending}
            onChange={(event) => setSource(event.target.value)}
          >
            <option value="">No source selected</option>
            {sources.map((account) => (
              <option key={account.instance_id} value={account.instance_id}>
                {catalog.find((module) => module.id === account.provider)
                  ?.label ?? account.provider}{" "}
                · {account.display_name || account.account_id}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={sending || !message.trim()}
      >
        {sending ? "Sending…" : "Send"}
      </Button>
      <div role="status" className="whitespace-pre-wrap break-words text-sm">
        {reply?.reply}
        {reply && onOpenMeeting && (
          <MeetingReferences
            references={reply.references}
            onOpen={onOpenMeeting}
          />
        )}
        {error && `${label} could not respond. Try again.`}
      </div>
    </form>
  );
}

function ModuleDetails({
  module,
  catalog,
  coreAccounts,
}: {
  module: ModuleDefinition;
  catalog: readonly ModuleDefinition[];
  coreAccounts: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const eventExports = module.exports.filter((port) =>
    module.capabilities?.some(({ event_export }) => event_export === port.id),
  );
  const subscribers = eventExports.length
    ? catalog.filter(
        (target) =>
          target.available &&
          target.id !== module.id &&
          target.inputs.some((input) =>
            eventExports.some((port) => port.schema === input.schema),
          ),
      )
    : [];
  const hasAccounts = module.kind === "connector";
  const [contextOpened, setContextOpened] = useState(false);
  const hasCapabilities = Boolean(
    module.capabilities?.length ||
    module.resources.length ||
    module.slots.length,
  );
  const capabilities = (
    <div className="grid min-w-0 gap-5">
      {Boolean(module.capabilities?.length) && (
        <section className="grid gap-2" aria-label="Module capabilities">
          <h3 className="text-sm font-semibold">Capabilities</h3>
          <ul className="divide-y divide-border">
            {module.capabilities?.map(({ id, label, purpose, icon }) => (
              <li key={id} className="flex items-start gap-2.5 py-2.5">
                <IconTile className="mt-0.5 size-7 shrink-0">
                  <FunctionIcon icon={icon} />
                </IconTile>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{label}</p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">
                    {purpose}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {module.resources.length > 0 && (
        <section className="grid gap-2" aria-label="Owned resources">
          <h3 className="text-sm font-semibold">Owned data</h3>
          <ul className="divide-y divide-border text-xs">
            {module.resources.map((resource) => (
              <li
                key={resource.name}
                className="flex items-baseline justify-between gap-2 py-2"
              >
                <span className="min-w-0 break-words font-medium">
                  {resourceLabel(module, resource)}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {Object.keys(resource.fields).length} fields
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {module.slots.length > 0 && (
        <section className="grid gap-2" aria-label="Extension slots">
          <h3 className="text-sm font-semibold">Extension slots</h3>
          <ul className="grid gap-1 text-xs text-muted-foreground">
            {module.slots.map((slot) => (
              <li key={slot.id}>
                {slot.id} · {slot.capacity}{" "}
                {slot.capacity === 1 ? "place" : "places"}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
  return (
    <Tabs
      defaultValue={hasAccounts ? "accounts" : "capabilities"}
      onValueChange={(tab) => {
        if (tab === "context") setContextOpened(true);
      }}
      className="gap-4"
    >
      <TabsList
        className="setup-inspector-tabs w-full"
        aria-label="Module details"
      >
        {hasAccounts && <TabsTrigger value="accounts">Accounts</TabsTrigger>}
        <TabsTrigger value="capabilities">Capabilities</TabsTrigger>
        {hasAccounts && <TabsTrigger value="activity">Activity</TabsTrigger>}
        <TabsTrigger
          value="context"
          className="data-[state=active]:text-violet"
        >
          Context
        </TabsTrigger>
      </TabsList>
      {hasAccounts && (
        <TabsContent
          value="accounts"
          forceMount
          className="data-[state=inactive]:hidden"
        >
          <CoreAccountPanel module={module} service={coreAccounts} />
        </TabsContent>
      )}
      {hasAccounts && (
        <TabsContent value="activity">
          <ConnectorActivityPanel provider={module.id} />
        </TabsContent>
      )}
      <TabsContent value="capabilities">
        {hasCapabilities ? (
          capabilities
        ) : (
          <WorkspaceState
            artwork={
              <IconTile>
                <Blocks />
              </IconTile>
            }
            title="No capabilities exposed"
          />
        )}
      </TabsContent>
      <TabsContent
        value="context"
        forceMount
        className="grid gap-5 data-[state=inactive]:hidden"
      >
        {!module.contract && !subscribers.length && !module.inputs.length && (
          <WorkspaceState
            className="rounded-lg border border-border bg-surface-raised px-3 py-6"
            artwork={
              <img
                src={contextArtwork}
                alt=""
                width={720}
                height={240}
                className="h-auto w-full max-w-64"
              />
            }
            title="No context configured"
            description="This module has no context settings or connected inputs."
          />
        )}
        {contextOpened && module.contract && (
          <ContractEditor
            key={JSON.stringify(module.contract)}
            module={module}
            service={coreAccounts}
          />
        )}
        {subscribers.map((target) => (
          <ModuleInputs
            key={target.id}
            module={target}
            catalog={catalog}
            service={coreAccounts}
            publisher={module.id}
          />
        ))}
        {module.inputs.length > 0 && (
          <ModuleInputs
            module={module}
            catalog={catalog}
            service={coreAccounts}
          />
        )}
        {coreAccounts.message && !module.inputs.length && (
          <p role="status" className="text-xs text-muted-foreground">
            {coreAccounts.message}
          </p>
        )}
      </TabsContent>
    </Tabs>
  );
}

function ContractEditor({
  module,
  service,
}: {
  module: ModuleDefinition;
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const original = JSON.stringify(module.contract, null, 2);
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const errorId = useId();
  return (
    <form
      className="grid gap-2 text-xs"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        try {
          const contract = JSON.parse(draft);
          if (
            !contract ||
            !Array.isArray(contract.orchestrator) ||
            typeof contract.sync_to_database !== "boolean"
          ) {
            setError(
              "Enter an orchestrator function list and a database sync setting.",
            );
            return;
          }
          void service.saveModuleContract(module.id, contract);
        } catch {
          setError("Enter valid JSON.");
        }
      }}
    >
      <h3 className="text-sm font-semibold">Module contract</h3>
      <Suspense
        fallback={
          <StateRows
            label="Loading JSON editor…"
            count={3}
            className="rounded-md border border-border"
          />
        }
      >
        <JsonEditor
          label="Module contract JSON"
          initialValue={original}
          invalid={Boolean(error)}
          describedBy={errorId}
          onChange={(value) => {
            setDraft(value);
            setError("");
          }}
        />
      </Suspense>
      <p
        id={errorId}
        role={error ? "alert" : undefined}
        className={error ? "text-destructive" : "sr-only"}
      >
        {error || "Edit the JSON contract and save to apply your changes."}
      </p>
      <Button
        type="submit"
        size="sm"
        variant={draft === original ? "outline" : "default"}
        className="justify-self-end"
        disabled={draft === original || service.busy}
      >
        Save contract
      </Button>
    </form>
  );
}

function ModuleInputs({
  module,
  catalog,
  service,
  publisher,
}: {
  publisher?: string;
  module: ModuleDefinition;
  catalog: readonly ModuleDefinition[];
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [selection, setSelection] = useState("");
  const sourceField = useId();
  const links = service.moduleLinks;
  const active =
    links?.filter(
      ({ target_module, source }) =>
        target_module === module.id &&
        (!publisher || source.module === publisher),
    ) ?? [];
  const choices = compatibleExports(
    module,
    publisher
      ? catalog
          .filter(({ id }) => id === publisher)
          .map((source) => ({
            ...source,
            exports: source.exports.filter(({ id }) =>
              source.capabilities?.some(
                ({ event_export }) => event_export === id,
              ),
            ),
          }))
      : catalog,
    service.data?.accounts ?? [],
    active,
  );
  const selected = choices.get(selection);

  return (
    <section className="grid gap-2" aria-label="Declared inputs">
      <h3 className="text-sm font-semibold">
        {publisher ? `${module.label} subscription` : "Inputs"}
      </h3>
      <ul className="grid gap-2 text-xs text-muted-foreground">
        {module.inputs.map((input) => (
          <li key={input.id} className="grid gap-1">
            <span>{input.purpose}</span>
            <code className="break-all font-mono">{input.schema}</code>
          </li>
        ))}
      </ul>
      {links === null ? (
        <WorkspaceState
          error
          title="Module links unavailable"
          className="rounded-md border border-border py-5"
          onRetry={() => void service.reload()}
        />
      ) : !links ? (
        <StateRows label="Loading module links…" count={2} />
      ) : !active.length && !choices.size ? (
        <WorkspaceState
          title="No compatible sources"
          description="Linked modules with a compatible export appear here."
          className="rounded-md border border-border py-5"
        />
      ) : null}
      {active.length > 0 && (
        <ul aria-label="Enabled sources" className="grid gap-2 text-xs">
          {active.map((link) => {
            const source = catalog.find(({ id }) => id === link.source.module);
            const account = service.data?.accounts.find(
              ({ instance_id }) => instance_id === link.source.instance_id,
            );
            return (
              <li
                key={link.id}
                className="flex items-center justify-between gap-2 rounded-md border p-2"
              >
                <span className="min-w-0 break-words">
                  {source?.label ?? link.source.module} ·{" "}
                  {account?.display_name ||
                    account?.account_id ||
                    (source
                      ? exportLabel(source, link.source.export)
                      : link.source.export)}
                  <span className="block text-muted-foreground">
                    Subscribed · {link.input}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={service.busy}
                  onClick={() => void service.disconnectModule(link.id)}
                >
                  Disconnect
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {links && module.available && choices.size > 0 && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (selected)
              void service.connectModule(selected.request).then((ok) => {
                if (ok) setSelection("");
              });
          }}
        >
          <div className="grid gap-1.5">
            <label htmlFor={sourceField} className="text-xs font-medium">
              Source export
            </label>
            <Select
              value={selected ? selection : ""}
              onValueChange={setSelection}
              required
            >
              <SelectTrigger id={sourceField} className="w-full min-w-0">
                <SelectValue placeholder="Choose a linked source" />
              </SelectTrigger>
              <SelectContent position="popper">
                {Array.from(choices, ([key, choice]) => (
                  <SelectItem key={key} value={key}>
                    {choice.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" size="sm" disabled={!selected || service.busy}>
            Connect
          </Button>
        </form>
      )}
      {service.message && !publisher && (
        <p role="status" className="text-xs">
          {service.message}
        </p>
      )}
    </section>
  );
}

export default function SetupCanvas(props: SetupProps) {
  return (
    <ReactFlowProvider>
      <SetupWorkbench key={props.accountId} {...props} />
    </ReactFlowProvider>
  );
}

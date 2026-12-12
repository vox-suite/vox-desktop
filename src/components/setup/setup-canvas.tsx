import {
  useCallback,
  useEffect,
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
  Network,
  Plug,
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
import { MeetingAccessEditor } from "./meeting-access-editor";
import { AgentIdentityEditor } from "./agent-identity-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { IconTile } from "@/components/ui/icon-tile";
import { Separator } from "@/components/ui/separator";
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
import { PageBody, PageContainer } from "@/components/ui/page-container";
import { connectionsTitle } from "@/components/shell/shell-tabs";
import { useTheme } from "@/lib/theme";
import { SetupDial } from "./setup-dial";
import { SetupDither } from "./setup-dither";
import { ModuleIcon, SetupModuleNode, SetupWire } from "./setup-node";
import {
  askAgent,
  type useCoreConnectorAccounts,
  type CoreAccount,
} from "./core-connector-accounts";
import { CoreAccountPanel } from "./core-account-panel";
import {
  agentDialRadius,
  compatibleExports,
  graphEdges,
  layoutNodes,
  moduleFamily,
  operationLabel,
  readCanvasModules,
  type ModuleDefinition,
  type Operation,
  type PermissionEdge,
  type SetupNode,
  type SetupEdge,
} from "./setup-model";
import "./setup.css";

const nodeTypes = { setup: SetupModuleNode };
const edgeTypes = { setup: SetupWire };
const fitOptions = { padding: 0.1, maxZoom: 1.08 };
const dragType = "application/x-vox-setup-node";
const stackFamilies = [
  { family: "core", label: "Core services", Icon: Network },
  { family: "app", label: "App connectors", Icon: Plug },
  { family: "module", label: "Vox modules", Icon: Blocks },
] as const;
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
  accountId: string;
  coreAccounts: ReturnType<typeof useCoreConnectorAccounts>;
};

function SetupWorkbench({ accountId, coreAccounts }: SetupProps) {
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
  const [wireFocus, setWireFocus] = useState<Operation>();
  const [announcement, setAnnouncement] = useState("");
  const graph = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLElement>(null);
  const { getNodes, getNodesBounds, setViewport, viewportInitialized } =
    useReactFlow<SetupNode, SetupEdge>();
  const theme = useTheme();
  const activeNodeId = inspector?.type === "node" ? inspector.id : undefined;
  const nodes = useMemo(
    () =>
      layoutNodes(visibleModules).map((node) => ({
        ...node,
        data: {
          ...node.data,
          status: connectorStatus(
            node.data.module,
            coreAccounts.loadError ? null : coreAccounts.data,
          ),
        },
        selected: node.id === activeNodeId,
      })),
    [visibleModules, activeNodeId, coreAccounts.data, coreAccounts.loadError],
  );
  const routes = useMemo(
    () => graphEdges(nodes, permissions),
    [nodes, permissions],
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
  const highlighted = wireCounts.some(
    ({ kind, count }) => kind === wireFocus && count,
  )
    ? wireFocus
    : undefined;
  const chatModule = visibleModules.find(({ setup }) => setup?.kind === "chat");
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
        selected: inspector?.type === "edge" && edge.id === inspector.id,
        className:
          highlighted &&
          edge.data &&
          !edge.data.operations.includes(highlighted)
            ? `${edge.className} setup-wire-muted`
            : edge.className,
      })),
    [routes, inspector, highlighted],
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
  }, [fitCanvas, viewportInitialized, visibleModules.length]);

  const onNodesChange: OnNodesChange<SetupNode> = (changes) => {
    const selected = changes.find(
      (change) => change.type === "select" && change.selected,
    );
    const node =
      selected?.type === "select"
        ? nodes.find((item) => item.id === selected.id)
        : undefined;
    if (node) setInspector({ type: "node", id: node.data.module.id });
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

  return (
    <PageContainer aria-label={connectionsTitle} className="bg-sidebar">
      {saveError && (
        <p role="status" className="px-4 py-2 text-xs text-destructive">
          Changes could not be saved to this device.
        </p>
      )}
      <PageBody
        scroll={false}
        className="setup-workbench"
        data-inspecting={inspecting}
      >
        <section
          aria-label="Module graph"
          className="vox-connections-panel setup-graph no-drag"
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
          <header className="setup-console-heading" ref={heading}>
            <div>
              <h1>{connectionsTitle}</h1>
              <p className="setup-topology-status" role="status">
                {topology.status === "loading" &&
                  "Loading backend permissions…"}
                {topology.status === "unavailable" &&
                  "Backend permissions unavailable"}
                {topology.status === "ready" &&
                  (topology.snapshot.coverage === "partial"
                    ? "Live permissions · partial coverage"
                    : "Live permissions")}
              </p>
            </div>
            <Dialog open={marketplaceOpen} onOpenChange={setMarketplaceOpen}>
              <DialogTrigger asChild>
                <Button
                  ref={addNodeButton}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="setup-add-node"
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
            onNodeClick={(_event, node) => select(node.data.module.id)}
            onEdgeClick={(_event, edge) =>
              setInspector({ type: "edge", id: edge.id })
            }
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
                <SetupDial counts={wireCounts} highlighted={highlighted} />
              )}
              {stackFamilies.map(({ family, label, Icon }) => {
                const members = nodes.filter(
                  (node) =>
                    node.id !== chatModule?.id &&
                    moduleFamily(node.data.module) === family,
                );
                if (!members.length) return null;
                const bounds = getNodesBounds(members);
                return (
                  <div
                    key={family}
                    className="setup-stack-label"
                    data-family={family}
                    style={{
                      top: Math.min(-95, bounds.y - 27),
                      left: bounds.x,
                      width: bounds.width,
                    }}
                  >
                    <Icon aria-hidden /> {label}
                  </div>
                );
              })}
            </ViewportPortal>
          </ReactFlow>
        </section>

        {inspecting && (
          <aside
            className="vox-connections-panel setup-inspector no-drag"
            aria-labelledby="connection-inspector-title"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.defaultPrevented) {
                event.stopPropagation();
                closeInspector();
              }
            }}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {selectedNode && (
                  <ModuleIcon module={selectedNode.data.module} />
                )}
                {selectedEdge && (
                  <IconTile>
                    <Link2 />
                  </IconTile>
                )}
                <div className="min-w-0">
                  <h2
                    id="connection-inspector-title"
                    className="truncate font-heading text-sm font-semibold"
                  >
                    {selectedNode
                      ? selectedNode.data.module.label
                      : selectedEdge?.data
                        ? wireTitle(selectedEdge.data.kind)
                        : "Account settings"}
                  </h2>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {selectedNode?.data.module.kind === "connector" &&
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
                  )}
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Close details"
                  onClick={closeInspector}
                >
                  <X />
                </Button>
              </div>
            </div>
            <div
              className="setup-inspector-content"
              key={inspector && `${inspector.type}:${inspector.id}`}
            >
              {selectedNode?.id === "agent_identity" && (
                <AgentIdentityEditor key={accountId} />
              )}
              {selectedNode?.id === "meetings" && (
                <MeetingAccessEditor key={accountId} />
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
                agentCanInvoke && <AgentPrompt label={chatModule.label} />}
              {selectedNode &&
                selectedNode.id === chatModule?.id &&
                topology.status === "ready" &&
                !agentCanInvoke && (
                  <p className="text-xs text-muted-foreground">
                    Agent dispatch is unavailable.
                  </p>
                )}
              {selectedNode &&
                selectedNode.id === chatModule?.id &&
                wireCounts.length > 0 && (
                  <section
                    className="mt-4 grid gap-2"
                    aria-labelledby="connection-types-title"
                  >
                    <h3
                      id="connection-types-title"
                      className="text-xs font-semibold"
                    >
                      Permissions
                    </h3>
                    <ul className="setup-connection-types" role="list">
                      {wireCounts.map(({ kind, label, count }) => (
                        <li key={kind} data-wire={kind}>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`${label}, ${count} ${count === 1 ? "connection" : "connections"}`}
                            aria-pressed={highlighted === kind}
                            disabled={count === 0}
                            onClick={() =>
                              setWireFocus((current) =>
                                current === kind ? undefined : kind,
                              )
                            }
                          >
                            <span aria-hidden />
                            {label} {count}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              {selectedEdge && (
                <LinkDetails
                  edge={selectedEdge}
                  accounts={coreAccounts.data?.accounts ?? []}
                  onSelect={select}
                />
              )}
            </div>
          </aside>
        )}
        <span role="status" className="sr-only">
          {announcement}
        </span>
      </PageBody>
    </PageContainer>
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
      <p role="status" className="setup-library-empty">
        {normalized ? "No modules match your search." : "No modules available."}
      </p>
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
            ["Source", from],
            ["Destination", to],
          ] as const
        ).map(([label, endpoint]) => (
          <div key={label}>
            {label === "Destination" && (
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

function AgentPrompt({ label }: { label: string }) {
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !message.trim()) return;
    setSending(true);
    setReply("");
    setError(false);
    try {
      setReply(await askAgent(message.trim()));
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
        {reply}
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
  return (
    <div className="grid gap-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {module.description}
      </p>
      {module.kind === "connector" && (
        <>
          <CoreAccountPanel module={module} service={coreAccounts} />
          <Separator />
        </>
      )}
      {module.exports.length > 0 && (
        <section className="grid gap-2" aria-label="Declared exports">
          <h3 className="text-xs font-semibold">Exposes</h3>
          <ul className="grid gap-2 text-xs">
            {module.exports.map((port) => (
              <li key={port.id} className="grid gap-1 rounded-md border p-2">
                <span className="font-mono">{port.id}</span>
                <span>{port.purpose}</span>
                <span className="break-words text-muted-foreground">
                  {port.resource} · {port.fields.join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {module.inputs.length > 0 && (
        <ModuleInputs
          module={module}
          catalog={catalog}
          service={coreAccounts}
        />
      )}
      {module.resources.length > 0 && (
        <section className="grid gap-2" aria-label="Owned resources">
          <h3 className="text-xs font-semibold">Owns</h3>
          <ul className="grid gap-1 text-xs">
            {module.resources.map((resource) => (
              <li key={resource.name}>
                <span className="font-mono">{resource.name}</span>
                <span className="ml-1 text-muted-foreground">
                  · {Object.keys(resource.fields).length} fields
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {module.slots.length > 0 && (
        <section className="grid gap-2" aria-label="Extension slots">
          <h3 className="text-xs font-semibold">Extension slots</h3>
          <ul className="grid gap-1 text-xs">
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
}

function ModuleInputs({
  module,
  catalog,
  service,
}: {
  module: ModuleDefinition;
  catalog: readonly ModuleDefinition[];
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [selection, setSelection] = useState("");
  const links = service.moduleLinks;
  const active =
    links?.filter(({ target_module }) => target_module === module.id) ?? [];
  const choices = compatibleExports(
    module,
    catalog,
    service.data?.accounts ?? [],
    active,
  );
  const selected = choices.get(selection);

  return (
    <section className="grid gap-2" aria-label="Declared inputs">
      <h3 className="text-xs font-semibold">Expects</h3>
      <ul className="grid gap-2 text-xs">
        {module.inputs.map((input) => (
          <li key={input.id} className="grid gap-1 rounded-md border p-2">
            <span className="font-mono">
              {input.id} · {input.schema}
            </span>
            <span>{input.purpose}</span>
          </li>
        ))}
      </ul>
      {!links && (
        <p role="status" className="text-xs text-muted-foreground">
          {links === null
            ? "Module links unavailable."
            : "Loading module links…"}
        </p>
      )}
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
                    link.source.export}
                  <span className="block text-muted-foreground">
                    Enabled · {link.input}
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
          <label className="grid gap-1 text-xs">
            Source export
            <select
              className="min-w-0 rounded-md border bg-background p-2"
              value={selected ? selection : ""}
              onChange={(event) => setSelection(event.target.value)}
              required
            >
              <option value="">Choose a linked source</option>
              {Array.from(choices, ([key, choice]) => (
                <option key={key} value={key}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" disabled={!selected || service.busy}>
            Connect
          </Button>
        </form>
      )}
      {service.message && (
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

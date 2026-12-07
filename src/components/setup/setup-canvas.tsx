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
  UsersRound,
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { PageBody, PageContainer } from "@/components/ui/page-container";
import { connectionsTitle } from "@/components/shell/shell-tabs";
import { ConnectorAccountPanel } from "@/components/connected-apps/connector-account-panel";
import { useConnectorAccounts } from "@/components/connected-apps/use-connector-accounts";
import { getBrand } from "@/components/connected-apps/brands";
import { StatusMessage } from "@/components/connected-apps/status-message";
import type { Connector } from "@/components/connected-apps/types";
import { useTheme } from "@/lib/theme";
import { SetupDial } from "./setup-dial";
import { SetupDither } from "./setup-dither";
import { ModuleIcon, SetupModuleNode, SetupWire } from "./setup-node";
import { RecipeEditor } from "./recipe-editor";
import { askAgent, useCoreConnectorAccounts, type CoreAccount } from "./core-connector-accounts";
import { CoreAccountPanel } from "./core-account-panel";
import {
  builtInKinds,
  agentDialRadius,
  draftKey,
  graphEdges,
  loadDraft,
  layoutNodes,
  moduleInfo,
  operationLabels,
  operations,
  isProvider,
  nodeFamily,
  providers,
  saveDraft,
  views,
  type AddableKind,
  type NodeKind,
  type Operation,
  type PermissionEdge,
  type ProviderKind,
  type Recipe,
  type SetupNode,
  type SetupEdge,
  type WireKind,
  type ViewKind,
} from "./setup-model";
import "./setup.css";

const nodeTypes = { setup: SetupModuleNode };
const edgeTypes = { setup: SetupWire };
const fitOptions = { padding: 0.1, maxZoom: 1.08 };
const dragType = "application/x-vox-setup-node";
const addedKinds: readonly string[] = [...providers, ...views];
const providerKinds: readonly NodeKind[] = providers;
const viewKinds: readonly NodeKind[] = views;
const stackFamilies = [
  { family: "core", label: "Core services", Icon: Network },
  { family: "app", label: "App connectors", Icon: Plug },
  { family: "module", label: "Vox modules", Icon: Blocks },
] as const;
const noPermissions: readonly PermissionEdge[] = [];

function isAddableKind(kind: string): kind is AddableKind {
  return addedKinds.includes(kind);
}

type Inspector =
  | { type: "node"; id: NodeKind }
  | { type: "edge"; id: string }
  | { type: "account"; id: string };

function connectorStatus(
  kind: NodeKind,
  snapshot: ReturnType<typeof useCoreConnectorAccounts>["data"],
): SetupNode["data"]["status"] {
  if (!snapshot || !isProvider(kind)) return;
  const matches = snapshot.accounts.filter((account) => account.provider === kind);
  if (matches.some((account) => account.sync_state === "running")) return "syncing";
  if (matches.some((account) => account.sync_state === "failed")) return "failed";
  if (matches.length) return "linked";
  return snapshot.providers[kind] ? "unlinked" : "unavailable";
}

function SetupWorkbench({ accountId }: { accountId: string }) {
  const key = draftKey(accountId);
  const [initial] = useState(() => loadDraft(key));
  const [modules, setModules] = useState(initial.modules);
  const [recipes, setRecipes] = useState(initial.recipes);
  const [inspector, setInspector] = useState<Inspector>();
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const addNodeButton = useRef<HTMLButtonElement>(null);
  const accounts = useConnectorAccounts();
  const coreAccounts = useCoreConnectorAccounts(accountId);
  const { topology } = coreAccounts;
  const permissions = topology.status === "ready" ? topology.snapshot.edges : noPermissions;
  const linkedAccounts = coreAccounts.data?.accounts;
  const serverModules = useMemo(() => new Set([
    ...(linkedAccounts?.map(({ provider }) => provider) ?? []),
    ...permissions.flatMap(({ from, to }) => [from, to]).filter(isAddableKind),
  ]), [linkedAccounts, permissions]);
  const visibleModules = useMemo(
    () => [...new Set([...modules, ...serverModules])],
    [modules, serverModules],
  );
  const [saveError, setSaveError] = useState(false);
  const [wireFocus, setWireFocus] = useState<Operation>();
  const [announcement, setAnnouncement] = useState("");
  const [removal, setRemoval] = useState<{
    kind: AddableKind;
    count: number;
  }>();
  const graph = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLElement>(null);
  const {
    getNodes,
    getNodesBounds,
    setViewport,
    viewportInitialized,
  } = useReactFlow<SetupNode, SetupEdge>();
  const theme = useTheme();
  const activeNodeId = inspector?.type === "node" ? inspector.id : undefined;
  const nodes = useMemo(
    () =>
      layoutNodes(visibleModules, permissions).map((node) => ({
        ...node,
        data: {
          ...node.data,
          status: connectorStatus(
            node.data.kind,
            coreAccounts.loadError ? null : coreAccounts.data,
          ),
        },
        selected: node.id === activeNodeId,
      })),
    [visibleModules, permissions, activeNodeId, coreAccounts.data, coreAccounts.loadError],
  );
  const routes = useMemo(
    () => graphEdges(nodes, permissions),
    [nodes, permissions],
  );
  const wireCounts = useMemo(() => operations.map((kind) => ({
    kind,
    label: operationLabels[kind],
    count: routes.filter(({ data }) => data?.operations.includes(kind)).length,
  })), [routes]);
  const highlighted = wireCounts.some(({ kind, count }) => kind === wireFocus && count)
    ? wireFocus
    : undefined;
  const agentCanInvoke = permissions.some(({ from, to, operations }) =>
    from === "agent" && to === "orchestrator" && operations.includes("invoke")
  );
  const edges = useMemo(
    () =>
      routes.map((edge) => ({
        ...edge,
        selected: inspector?.type === "edge" && edge.id === inspector.id,
        className:
          highlighted && edge.data && !edge.data.operations.includes(highlighted)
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
  const selectedAccount =
    inspector?.type === "account"
      ? accounts.connectors.find((app) => app.id === inspector.id)
      : undefined;
  const inspecting = !!(selectedNode || selectedEdge || selectedAccount);
  const availableProviders = providers.filter((kind) =>
    nodes.some((node) => node.id === kind),
  );

  useEffect(() => {
    let error = false;
    try {
      saveDraft(key, { modules, recipes });
    } catch {
      error = true;
    }
    const frame = requestAnimationFrame(() => setSaveError(error));
    return () => cancelAnimationFrame(frame);
  }, [key, modules, recipes]);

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
    if (node) setInspector({ type: "node", id: node.data.kind });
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

  function select(kind: NodeKind) {
    setMarketplaceOpen(false);
    setInspector({ type: "node", id: kind });
  }

  function manageAccount(id: string) {
    setMarketplaceOpen(false);
    accounts.setMessage("");
    setInspector({ type: "account", id });
  }

  function add(kind: AddableKind) {
    select(kind);
    if (modules.includes(kind)) return;
    setModules((current) =>
      current.includes(kind) ? current : [...current, kind],
    );
    setAnnouncement(`${moduleInfo[kind].title} added to the canvas.`);
  }

  function remove(kind: AddableKind) {
    setModules((current) => current.filter((module) => module !== kind));
    setRecipes((current) =>
      current.filter(
        (recipe) => recipe.provider !== kind && recipe.destination !== kind,
      ),
    );
    setRemoval(undefined);
    closeInspector();
    setAnnouncement(`${moduleInfo[kind].title} removed from the canvas.`);
  }

  function requestRemoval(kind: AddableKind) {
    const count = recipes.filter(
      (recipe) => recipe.provider === kind || recipe.destination === kind,
    ).length;
    if (count) setRemoval({ kind, count });
    else remove(kind);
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
    if (isAddableKind(kind)) {
      add(kind);
    }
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
                {topology.status === "loading" && "Loading backend permissions…"}
                {topology.status === "unavailable" && "Backend permissions unavailable"}
                {topology.status === "ready" && (topology.snapshot.coverage === "partial"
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
                          Browse app connectors, Vox modules, and accounts.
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
                        <TabsTrigger value="accounts">
                          <UsersRound aria-hidden /> Accounts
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
                    <TabsContent value="apps" className="setup-marketplace-content">
                      <Library
                        category="apps"
                        activeNodeId={activeNodeId}
                        nodes={nodes}
                        query={query}
                        onAdd={add}
                        onSelect={select}
                      />
                    </TabsContent>
                    <TabsContent value="vox" className="setup-marketplace-content">
                      <Library
                        category="vox"
                        activeNodeId={activeNodeId}
                        nodes={nodes}
                        query={query}
                        onAdd={add}
                        onSelect={select}
                      />
                    </TabsContent>
                    <TabsContent value="accounts" className="setup-marketplace-content">
                      <AccountLibrary
                        connectors={accounts.connectors}
                        query={query}
                        onSelect={manageAccount}
                      />
                    </TabsContent>
                  </Tabs>
                  {!selectedAccount && (accounts.pending || accounts.message) && (
                    <DialogFooter variant="compact">
                      <StatusMessage
                        message={accounts.message || "Waiting for connection. Finish authorization in your browser."}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] leading-4 text-muted-foreground [&>svg]:size-3.5"
                      />
                      {accounts.pending && (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={accounts.busy}
                          onClick={() => void accounts.cancelSetup()}
                        >
                          Cancel setup
                        </Button>
                      )}
                    </DialogFooter>
                  )}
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
            onNodeClick={(_event, node) => select(node.data.kind)}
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
              <SetupDial counts={wireCounts} highlighted={highlighted} />
              {stackFamilies.map(({ family, label, Icon }) => {
                const members = nodes.filter(
                  (node) =>
                    node.id !== "agent" && nodeFamily[node.data.kind] === family,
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
                {selectedNode && <ModuleIcon kind={selectedNode.data.kind} />}
                {selectedEdge && (
                  <IconTile>
                    <Link2 />
                  </IconTile>
                )}
                <div className="min-w-0">
                  <h2 id="connection-inspector-title" className="truncate font-heading text-sm font-semibold">
                    {selectedNode
                      ? moduleInfo[selectedNode.data.kind].title
                      : selectedEdge?.data
                        ? wireTitles[selectedEdge.data.kind]
                        : "Account settings"}
                  </h2>
                  {selectedNode && (
                    <p className="truncate text-xs text-muted-foreground">
                      {moduleInfo[selectedNode.data.kind].subtitle}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {selectedNode && isAddableKind(selectedNode.data.kind) && !serverModules.has(selectedNode.data.kind) && (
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
                          if (selectedNode && isAddableKind(selectedNode.data.kind)) {
                            requestRemoval(selectedNode.data.kind);
                          }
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
              {selectedNode && (
                <ModuleDetails
                  kind={selectedNode.data.kind}
                  parents={selectedNode.data.parents}
                  available={availableProviders}
                  recipes={recipes}
                  onSave={(recipe) => {
                    setRecipes((current) =>
                      current.some((item) => item.id === recipe.id)
                        ? current.map((item) =>
                            item.id === recipe.id ? recipe : item,
                          )
                        : [...current, recipe],
                    );
                    setAnnouncement(`Recipe draft ${recipe.name} saved.`);
                  }}
                  onRemoveRecipe={(id) => {
                    setRecipes((current) =>
                      current.filter((recipe) => recipe.id !== id),
                    );
                    setAnnouncement("Recipe draft removed.");
                  }}
                  onSelect={select}
                  coreAccounts={coreAccounts}
                />
              )}
              {selectedNode?.id === "agent" && agentCanInvoke && <AgentPrompt />}
              {selectedNode?.id === "agent" && topology.status === "ready" && !agentCanInvoke && (
                <p className="text-xs text-muted-foreground">Agent dispatch is unavailable.</p>
              )}
              {selectedNode?.id === "agent" && (
                <section className="mt-4 grid gap-2" aria-labelledby="connection-types-title">
                  <h3 id="connection-types-title" className="text-xs font-semibold">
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
                            setWireFocus((current) => (current === kind ? undefined : kind))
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
              {selectedAccount && (
                <>
                  {accounts.loading ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      Loading account settings…
                    </p>
                  ) : (
                    <ConnectorAccountPanel
                      connector={selectedAccount}
                      accounts={accounts}
                    />
                  )}
                </>
              )}
            </div>
          </aside>
        )}
        <span role="status" className="sr-only">
          {announcement}
        </span>
      </PageBody>
      <Dialog
        open={!!removal}
        onOpenChange={(open) => {
          if (!open) setRemoval(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Remove {removal && moduleInfo[removal.kind].title}?
            </DialogTitle>
            <DialogDescription>
              This also removes {removal?.count} saved{" "}
              {removal?.count === 1 ? "recipe" : "recipes"} from the canvas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoval(undefined)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => removal && remove(removal.kind)}
            >
              Remove module
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function Library({
  category,
  activeNodeId,
  nodes,
  query,
  onAdd,
  onSelect,
}: {
  category: "apps" | "vox";
  activeNodeId?: NodeKind;
  nodes: SetupNode[];
  query: string;
  onAdd: (kind: AddableKind) => void;
  onSelect: (kind: NodeKind) => void;
}) {
  const groups: { title?: string; items: readonly NodeKind[] }[] =
    category === "apps"
      ? [{ items: providers }]
      : [
          { title: "Data views", items: views },
          { title: "Built in", items: builtInKinds },
        ];
  const normalized = query.trim().toLowerCase();
  const matching = groups
    .map(({ title, items }) => ({
      title,
      items: items.filter((kind) =>
        `${moduleInfo[kind].title} ${moduleInfo[kind].subtitle}`
          .toLowerCase()
          .includes(normalized),
      ),
    }))
    .filter(({ items }) => items.length > 0);
  if (!matching.length)
    return (
      <p role="status" className="setup-library-empty">
        No {category === "apps" ? "app connectors" : "Vox modules"} match your search.
      </p>
    );

  return (
    <div className="setup-library-groups">
      {matching.map(({ title, items }) => (
        <div key={title ?? category}>
          {title && <h3 className="setup-library-label">{title}</h3>}
          {items.map((kind) => {
            const info = moduleInfo[kind];
            const isAddable = isAddableKind(kind);
            const onCanvas = !isAddable || nodes.some((node) => node.id === kind);
            return (
              <Button
                key={kind}
                variant="ghost"
                className="setup-library-row"
                data-family={nodeFamily[kind]}
                aria-label={`${onCanvas ? "Select" : "Add"} ${info.title}`}
                aria-current={activeNodeId === kind ? "true" : undefined}
                data-on-canvas={onCanvas}
                draggable={!onCanvas}
                onDragStart={(event) => {
                  if (onCanvas) return;
                  event.dataTransfer.effectAllowed = "copy";
                  event.dataTransfer.setData(dragType, kind);
                }}
                onClick={() => {
                  if (!isAddable || onCanvas) onSelect(kind);
                  else onAdd(kind);
                }}
              >
                <ModuleIcon kind={kind} />
                <span className="setup-library-copy">
                  <span className="setup-library-name">{info.title}</span>
                  {isAddable && (
                    <span className="setup-library-subtitle">{info.subtitle}</span>
                  )}
                </span>
                <span className="setup-library-action" aria-hidden>
                  {!isAddable ? <LockKeyhole /> : onCanvas ? <Check /> : <Plus />}
                </span>
              </Button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function AccountLibrary({
  connectors,
  query,
  onSelect,
}: {
  connectors: Connector[];
  query: string;
  onSelect: (id: string) => void;
}) {
  const normalized = query.trim().toLowerCase();
  const matching = connectors.filter(
    (app) =>
      !providers.some((id) => id === app.id) &&
      `${app.name} ${app.description}`.toLowerCase().includes(normalized),
  );
  if (!matching.length)
    return (
      <p role="status" className="setup-library-empty">
        {normalized ? "No accounts match your search." : "No accounts to manage."}
      </p>
    );

  return matching.map((app) => {
    const brand = getBrand(app.id);
    return (
      <Button
        key={app.id}
        variant="ghost"
        className="setup-library-row"
        aria-label={`Manage ${app.name}`}
        title={brand.tagline}
        onClick={() => onSelect(app.id)}
      >
        <IconTile>
          {brand.logo ? <img src={brand.logo} alt="" /> : <brand.icon />}
        </IconTile>
        <span className="setup-library-name">{app.name}</span>
        <span className="setup-library-action" aria-hidden>
          <ArrowRight />
        </span>
      </Button>
    );
  });
}

const wireTitles: Record<WireKind, string> = {
  storage: "Record storage",
  invocation: "Tool invocation",
};

function LinkDetails({
  edge,
  accounts,
  onSelect,
}: {
  edge: SetupEdge;
  accounts: CoreAccount[];
  onSelect: (kind: NodeKind) => void;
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
                onClick={() => onSelect(endpoint)}
              >
                <ModuleIcon kind={endpoint} />
                {moduleInfo[endpoint].title}
                <ArrowRight aria-hidden className="ml-auto" />
              </Button>
            </dd>
          </div>
        ))}
      </dl>
      <ul className="grid gap-2" aria-label="Effective permissions">
        {rules.map((rule) => {
          const account = syncAccounts.find(({ instance_id }) => instance_id === rule.instance_id);
          return (
            <li key={rule.id} className="grid gap-2 rounded-md border p-2.5 text-xs">
              <ul className="setup-operation-labels" aria-label="Allowed operations">
                {rule.operations.map((operation) => (
                  <li key={operation} data-wire={operation}>{operationLabels[operation]}</li>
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
                    <dd className="break-all">{account?.display_name || account?.account_id || rule.instance_id}</dd>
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
            <li key={account.instance_id} className="grid gap-1 rounded-md border p-2.5 text-xs">
              <span className="font-medium">{account.display_name || account.account_id}</span>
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

function AgentPrompt() {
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
        Message Vox Agent
        <Textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2_000} required />
      </label>
      <Button type="submit" variant="outline" size="sm" className="justify-self-start" disabled={sending || !message.trim()}>
        {sending ? "Sending…" : "Send"}
      </Button>
      <div role="status" className="whitespace-pre-wrap break-words text-sm">
        {reply}
        {error && "Vox Agent could not respond. Try again."}
      </div>
    </form>
  );
}

function ModuleDetails({
  kind,
  parents,
  available,
  recipes,
  onSave,
  onRemoveRecipe,
  onSelect,
  coreAccounts,
}: {
  kind: NodeKind;
  parents: NodeKind[];
  available: ProviderKind[];
  recipes: Recipe[];
  onSave: (recipe: Recipe) => void;
  onRemoveRecipe: (id: string) => void;
  onSelect: (kind: NodeKind) => void;
  coreAccounts: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const info = moduleInfo[kind];
  const isView = viewKinds.includes(kind);
  const isProvider = providerKinds.includes(kind);
  return (
    <div className="grid gap-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {info.detail}
      </p>
      {isProvider && (
        <>
          <CoreAccountPanel provider={kind as ProviderKind} service={coreAccounts} />
          <Separator />
        </>
      )}
      {isView && parents.length > 0 && (
        <dl className="grid gap-1.5 rounded-lg bg-muted/40 p-2">
          <dt className="px-1 text-xs text-muted-foreground">Active sources</dt>
          <dd className="grid gap-1">
            {parents.map((parent) => (
                <Button
                  key={parent}
                  variant="ghost"
                  size="sm"
                  className="h-8 justify-start gap-2 px-1 [&>[data-slot=icon-tile]]:size-6 [&_img]:size-3.5"
                  onClick={() => onSelect(parent)}
                >
                  <ModuleIcon kind={parent} />
                  {moduleInfo[parent].title}
                  <ArrowRight aria-hidden className="ml-auto text-muted-foreground" />
                </Button>
              ))}
          </dd>
        </dl>
      )}
      {isView && (
        <Accordion
          type="single"
          collapsible
          defaultValue="recipes"
          className="setup-detail-disclosure"
        >
          <AccordionItem value="recipes">
            <AccordionTrigger>Recipe drafts</AccordionTrigger>
            <AccordionContent>
              <p className="mb-2 text-xs text-muted-foreground">Drafts are saved on this device.</p>
              <RecipeEditor
                key={kind}
                available={available}
                destination={kind as ViewKind}
                recipes={recipes.filter(
                  (recipe) => recipe.destination === kind,
                )}
                onSave={onSave}
                onRemove={onRemoveRecipe}
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </div>
  );
}

export default function SetupCanvas(props: { accountId: string }) {
  return (
    <ReactFlowProvider>
      <SetupWorkbench key={props.accountId} {...props} />
    </ReactFlowProvider>
  );
}

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  ArrowDown,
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
import {
  ModuleIcon,
  SetupConnectionLine,
  SetupModuleNode,
  SetupWire,
} from "./setup-node";
import { RecipeEditor } from "./recipe-editor";
import { useCoreConnectorAccounts } from "./core-connector-accounts";
import { CoreAccountPanel } from "./core-account-panel";
import {
  builtInKinds,
  agentDialRadius,
  draftKey,
  fieldNames,
  graphEdges,
  loadDraft,
  layoutNodes,
  linkId,
  moduleInfo,
  nodeFamily,
  providers,
  saveDraft,
  sourceFields,
  views,
  wireCategory,
  type AddableKind,
  type NodeKind,
  type ProviderKind,
  type Recipe,
  type SetupNode,
  type SetupEdge,
  type WireKind,
  type WireCategory,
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
const legend = [
  { kind: "tools", label: "Tools" },
  { kind: "storage", label: "Storage" },
  { kind: "mapping", label: "Recipes" },
  { kind: "manual", label: "Links" },
] as const;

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
  if (!snapshot || (kind !== "spotify" && kind !== "playstation")) return;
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
  const [links, setLinks] = useState(initial.links);
  const [linkSource, setLinkSource] = useState<NodeKind>();
  const [inspector, setInspector] = useState<Inspector>();
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const addNodeButton = useRef<HTMLButtonElement>(null);
  const accounts = useConnectorAccounts();
  const coreAccounts = useCoreConnectorAccounts(accountId);
  const [saveError, setSaveError] = useState(false);
  const [wireFocus, setWireFocus] = useState<WireCategory>();
  const [announcement, setAnnouncement] = useState("");
  const [removal, setRemoval] = useState<{
    kind: AddableKind;
    count: number;
    linkCount: number;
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
      layoutNodes(modules, recipes).map((node) => ({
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
    [modules, recipes, activeNodeId, coreAccounts.data, coreAccounts.loadError],
  );
  const routes = useMemo(
    () => graphEdges(nodes, recipes, links),
    [nodes, recipes, links],
  );
  const wireCounts = useMemo(() => {
    const counts: Record<WireCategory, number> = {
      tools: 0,
      storage: 0,
      mapping: 0,
      manual: 0,
    };
    for (const { data } of routes) {
      if (data) counts[wireCategory(data.kind)]++;
    }
    return legend.map((entry) => ({ ...entry, count: counts[entry.kind] }));
  }, [routes]);
  const highlighted = wireCounts.some(({ kind, count }) => kind === wireFocus && count)
    ? wireFocus
    : undefined;
  const edges = useMemo(
    () =>
      routes.map((edge) => ({
        ...edge,
        selected: inspector?.type === "edge" && edge.id === inspector.id,
        className:
          highlighted && edge.data && wireCategory(edge.data.kind) !== highlighted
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
      saveDraft(key, { modules, recipes, links });
    } catch {
      error = true;
    }
    const frame = requestAnimationFrame(() => setSaveError(error));
    return () => cancelAnimationFrame(frame);
  }, [key, modules, recipes, links]);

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
  }, [fitCanvas, viewportInitialized, modules]);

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

  function connectNodes(from: NodeKind, to: NodeKind) {
    if (from === to) return;
    const id = linkId(from, to);
    const reverseId = linkId(to, from);
    const existing = edges.find(
      (edge) => edge.id === id || edge.id === reverseId,
    );
    if (!existing) {
      setLinks((current) =>
        current.some(
          (link) =>
            (link.from === from && link.to === to) ||
            (link.from === to && link.to === from),
        )
          ? current
          : [...current, { from, to }],
      );
      setAnnouncement(
        `${moduleInfo[from].title} linked to ${moduleInfo[to].title}.`,
      );
    }
    setLinkSource(undefined);
    setInspector({ type: "edge", id: existing?.id ?? id });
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
    setLinks((current) =>
      current.filter((link) => link.from !== kind && link.to !== kind),
    );
    setRemoval(undefined);
    closeInspector();
    setAnnouncement(`${moduleInfo[kind].title} removed from the canvas.`);
  }

  function requestRemoval(kind: AddableKind) {
    const count = recipes.filter(
      (recipe) => recipe.provider === kind || recipe.destination === kind,
    ).length;
    const linkCount = links.filter(
      (link) => link.from === kind || link.to === kind,
    ).length;
    if (count || linkCount) setRemoval({ kind, count, linkCount });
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
            <h1>{connectionsTitle}</h1>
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
                >
                  <DialogHeader className="setup-marketplace-heading">
                    <DialogTitle>Add a node</DialogTitle>
                    <DialogDescription className="sr-only">
                      Browse app connectors and Vox modules.
                    </DialogDescription>
                  </DialogHeader>
                  <Tabs
                    defaultValue="apps"
                    orientation="vertical"
                    className="setup-marketplace-tabs"
                  >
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
                    <div className="setup-marketplace-status">
                      <StatusMessage
                        message={accounts.message || "Waiting for connection. Finish authorization in your browser."}
                        className="flex items-center gap-2 text-xs"
                      />
                      {accounts.pending && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={accounts.busy}
                          onClick={() => void accounts.cancelSetup()}
                        >
                          Cancel setup
                        </Button>
                      )}
                    </div>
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
            connectionLineComponent={SetupConnectionLine}
            connectionDragThreshold={5}
            connectionRadius={0}
            connectOnClick={false}
            isValidConnection={({ source, target }) => source !== target}
            onConnect={({ source, target }) => {
              const from = nodes.find((node) => node.id === source);
              const to = nodes.find((node) => node.id === target);
              if (from && to) connectNodes(from.data.kind, to.data.kind);
            }}
            onConnectEnd={(event, connection) => {
              const source = connection.fromNode?.data.kind as
                NodeKind | undefined;
              const point =
                "changedTouches" in event ? event.changedTouches[0] : event;
              if (connection.isValid || !source || !point) return;
              const element = document.elementFromPoint(
                point.clientX,
                point.clientY,
              );
              if (
                element?.closest(".react-flow__pane") &&
                !element.closest(".react-flow__node") &&
                graph.current?.contains(element)
              ) {
                setLinkSource(source);
              }
            }}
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
                {((selectedNode && isAddableKind(selectedNode.data.kind)) ||
                  selectedEdge?.data?.kind === "manual") && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={selectedNode ? "Node actions" : "Connection actions"}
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
                          } else if (selectedEdge) {
                            setLinks((current) =>
                              current.filter((link) => linkId(link.from, link.to) !== selectedEdge.id),
                            );
                            setAnnouncement("Canvas link removed.");
                            clearSelection();
                          }
                        }}
                      >
                        <Trash2 aria-hidden />
                        {selectedNode ? "Remove from canvas" : "Remove link"}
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
                    setAnnouncement(`Recipe ${recipe.name} saved.`);
                  }}
                  onRemoveRecipe={(id) => {
                    setRecipes((current) =>
                      current.filter((recipe) => recipe.id !== id),
                    );
                    setAnnouncement("Recipe removed.");
                  }}
                  onSelect={select}
                  onLink={setLinkSource}
                  coreAccounts={coreAccounts}
                />
              )}
              {selectedNode?.id === "agent" && (
                <section className="mt-4 grid gap-2" aria-labelledby="connection-types-title">
                  <h3 id="connection-types-title" className="text-xs font-semibold">
                    Connection types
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
                  recipes={recipes}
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
        open={!!linkSource}
        onOpenChange={(open) => {
          if (!open) setLinkSource(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Link {linkSource && moduleInfo[linkSource].title}
            </DialogTitle>
            <DialogDescription>
              Choose a destination node on this canvas.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1">
            {linkSource &&
              nodes
                .filter(({ data }) => data.kind !== linkSource)
                .map(({ data: { kind } }) => (
                  <Button
                    key={kind}
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={() => connectNodes(linkSource, kind)}
                  >
                    <ModuleIcon kind={kind} />
                    {moduleInfo[kind].title}
                    <ArrowRight aria-hidden className="ml-auto" />
                  </Button>
                ))}
          </div>
        </DialogContent>
      </Dialog>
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
              This also removes{" "}
              {[
                removal?.count &&
                  `${removal.count} saved ${removal.count === 1 ? "recipe" : "recipes"}`,
                removal?.linkCount &&
                  `${removal.linkCount} canvas ${removal.linkCount === 1 ? "link" : "links"}`,
              ]
                .filter(Boolean)
                .join(" and ")}{" "}
              from the canvas.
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
  tools: "Tool access",
  storage: "Record storage",
  mapping: "Recipe mapping",
  projection: "View storage",
  manual: "Canvas link",
};

const wireDescriptions: Record<WireKind, string> = {
  tools: "The source can call tools exposed by the destination.",
  storage: "The connector stores its own typed records in the database.",
  mapping: "Saved recipes map records from the connector into the view.",
  projection:
    "The view stores its own entries or measurements in the database.",
  manual: "A saved connection between these two nodes on your canvas.",
};

function LinkDetails({
  edge,
  recipes,
  onSelect,
}: {
  edge: SetupEdge;
  recipes: Recipe[];
  onSelect: (kind: NodeKind) => void;
}) {
  if (!edge.data) return null;
  const { kind, from, to } = edge.data;
  const view = kind === "mapping" ? to : kind === "projection" ? from : null;
  const mappedRecipes =
    view &&
    recipes.filter(
      (recipe) =>
        recipe.destination === view &&
        (kind !== "mapping" || recipe.provider === from),
    );
  return (
    <div className="grid gap-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {wireDescriptions[kind]}
      </p>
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
      {view && mappedRecipes && (
        <div className="grid gap-2 rounded-md border p-2.5">
          <h4 className="text-xs font-semibold">Recipes</h4>
          <ul className="grid gap-1 text-sm">
            {mappedRecipes.map((recipe) => (
              <li key={recipe.id}>{recipe.name}</li>
            ))}
          </ul>
          <Button variant="outline" size="sm" onClick={() => onSelect(view)}>
            Edit recipes
          </Button>
        </div>
      )}
      {kind === "manual" && nodeFamily[from] === "app" && nodeFamily[to] === "module" && (
        <Button variant="outline" size="sm" onClick={() => onSelect(to)}>
          Configure recipes
        </Button>
      )}
    </div>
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
  onLink,
  coreAccounts,
}: {
  kind: NodeKind;
  parents: NodeKind[];
  available: ProviderKind[];
  recipes: Recipe[];
  onSave: (recipe: Recipe) => void;
  onRemoveRecipe: (id: string) => void;
  onSelect: (kind: NodeKind) => void;
  onLink: (kind: NodeKind) => void;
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
      <section className="grid gap-2" aria-label="Routing">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Routing</h3>
          <Button variant="outline" size="sm" onClick={() => onLink(kind)}>
            <Link2 aria-hidden /> Link to…
          </Button>
        </div>
        {(isProvider || isView) && (
          <dl className="grid gap-1.5 rounded-lg bg-muted/40 p-2">
            <dt className="px-1 text-xs text-muted-foreground">
              {parents.length > 1 ? "Parents" : "Parent"}
            </dt>
            <dd className="grid gap-1">
              {parents.length
                ? parents.map((parent) => (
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
                ))
                : <span className="px-1 text-xs text-muted-foreground">Choose a source in a recipe</span>}
            </dd>
          </dl>
        )}
      </section>
      {isProvider && (
          <Accordion
            type="single"
            collapsible
            className="setup-detail-disclosure"
          >
            <AccordionItem value="fields">
              <AccordionTrigger>Available fields</AccordionTrigger>
              <AccordionContent>
                <dl className="grid gap-2 text-xs">
                  {sourceFields[kind as ProviderKind].outputs.map((field) => (
                    <div
                      key={field}
                      className="flex items-baseline justify-between gap-2 border-b pb-1.5 last:border-b-0"
                    >
                      <dt>{fieldNames[field]}</dt>
                      <dd className="text-right font-mono text-muted-foreground">
                        {field}
                      </dd>
                    </div>
                  ))}
                </dl>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
      )}
      {isView && (
        <Accordion
          type="single"
          collapsible
          defaultValue="recipes"
          className="setup-detail-disclosure"
        >
          <AccordionItem value="recipes">
            <AccordionTrigger>Recipes</AccordionTrigger>
            <AccordionContent>
              <RecipeEditor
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
      <SetupWorkbench {...props} />
    </ReactFlowProvider>
  );
}

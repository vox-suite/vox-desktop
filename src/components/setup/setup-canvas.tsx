import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Settings2,
  X,
  Check,
  CircleHelp,
  HardDrive,
  Maximize,
  Minus,
  Network,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type OnNodesChange,
  type OnEdgesChange,
  type XYPosition,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { IconTile } from "@/components/ui/icon-tile";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { ConnectorAccountPanel } from "@/components/connected-apps/connector-account-panel";
import { useConnectorAccounts } from "@/components/connected-apps/use-connector-accounts";
import { getBrand } from "@/components/connected-apps/brands";
import { StatusMessage } from "@/components/connected-apps/status-message";
import type { Connector } from "@/components/connected-apps/types";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTheme } from "@/lib/theme";
import { ModuleIcon, SetupModuleNode } from "./setup-node";
import { RecipeEditor } from "./recipe-editor";
import {
  draftKey,
  fieldNames,
  graphEdges,
  loadDraft,
  makeNode,
  moduleInfo,
  providers,
  saveDraft,
  sourceFields,
  views,
  type AddableKind,
  type NodeKind,
  type ProviderKind,
  type Recipe,
  type SetupNode,
  type SetupEdge,
  type WireKind,
  type ViewKind,
} from "./setup-model";
import "./setup.css";

const nodeTypes = { setup: SetupModuleNode };
const fitOptions = { padding: 0.22, maxZoom: 1.08 };
const dragType = "application/x-vox-setup-node";
const addedKinds: readonly string[] = [...providers, ...views];
const providerKinds: readonly NodeKind[] = providers;
const viewKinds: readonly NodeKind[] = views;

type Inspector =
  | { type: "node"; id: NodeKind }
  | { type: "edge"; id: string }
  | { type: "account"; id: string };

function SetupWorkbench({ accountId }: { accountId: string }) {
  const key = draftKey(accountId);
  const [initial] = useState(() => loadDraft(key));
  const [nodes, setNodes, applyChanges] = useNodesState(initial.nodes);
  const [recipes, setRecipes] = useState(initial.recipes);
  const [inspector, setInspector] = useState<Inspector>();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const accounts = useConnectorAccounts();
  const [saveError, setSaveError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [announcement, setAnnouncement] = useState("");
  const [removal, setRemoval] = useState<{
    kind: AddableKind;
    count: number;
  }>();
  const fitNext = useRef(false);
  const { fitView, screenToFlowPosition, zoomIn, zoomOut } = useReactFlow<
    SetupNode,
    SetupEdge
  >();
  const theme = useTheme();
  const edges = useMemo(
    () =>
      graphEdges(nodes, recipes).map((edge) => ({
        ...edge,
        selected: inspector?.type === "edge" && edge.id === inspector.id,
      })),
    [nodes, recipes, inspector],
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
    if (nodes.some((node) => node.dragging)) return;
    let error = false;
    try {
      saveDraft(key, nodes, recipes);
    } catch {
      error = true;
    }
    const frame = requestAnimationFrame(() => setSaveError(error));
    return () => cancelAnimationFrame(frame);
  }, [key, nodes, recipes]);

  useEffect(() => {
    if (!fitNext.current) return;
    const frame = requestAnimationFrame(() => {
      fitNext.current = false;
      void fitView(fitOptions);
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, nodes.length]);

  const onNodesChange: OnNodesChange<SetupNode> = (changes) => {
    const selected = changes.find(
      (change) => change.type === "select" && change.selected,
    );
    const node =
      selected?.type === "select"
        ? nodes.find((item) => item.id === selected.id)
        : undefined;
    if (node) setInspector({ type: "node", id: node.data.kind });
    applyChanges(changes);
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
    setNodes((current) =>
      current.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
    );
  }

  function closeInspector() {
    clearSelection();
    requestAnimationFrame(() => search.current?.focus());
  }

  function select(kind: NodeKind) {
    setNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === kind })),
    );
    setInspector({ type: "node", id: kind });
  }

  function manageAccount(id: string) {
    clearSelection();
    accounts.setMessage("");
    setInspector({ type: "account", id });
  }

  function add(kind: AddableKind, position?: XYPosition) {
    if (nodes.some((node) => node.id === kind)) {
      select(kind);
      return;
    }
    fitNext.current = !position;
    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      { ...makeNode(kind, position), selected: true },
    ]);
    setInspector({ type: "node", id: kind });
    setAnnouncement(`${moduleInfo[kind].title} added to the canvas.`);
  }

  function remove(kind: AddableKind) {
    setNodes((current) => current.filter((node) => node.id !== kind));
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

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const kind = event.dataTransfer.getData(dragType);
    if (addedKinds.includes(kind)) {
      add(
        kind as AddableKind,
        screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      );
    }
  }

  return (
    <PageContainer aria-labelledby="setup-title">
      <PageHeader className="setup-header" data-tauri-drag-region>
        <div className="flex min-w-0 items-center gap-3">
          <IconTile>
            <Network />
          </IconTile>
          <div className="min-w-0">
            <h1
              id="setup-title"
              className="truncate font-heading text-lg leading-tight font-semibold"
            >
              Connections
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Connect your apps and map the data Vox can use.
            </p>
          </div>
        </div>
        <Badge
          variant={saveError ? "destructive" : "outline"}
          className="setup-save-status"
          role="status"
        >
          <HardDrive aria-hidden />{" "}
          {saveError ? "Storage unavailable" : "Local draft"}
        </Badge>
      </PageHeader>
      <PageBody
        scroll={false}
        className="setup-workbench"
        data-inspecting={inspecting}
      >
        <section
          aria-label="Module graph"
          className="setup-graph no-drag"
          onDrop={drop}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(dragType)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }
          }}
        >
          <ReactFlow<SetupNode, SetupEdge>
            aria-label="Connections canvas"
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            colorMode={theme}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_event, node) => select(node.data.kind)}
            onEdgeClick={(_event, edge) =>
              setInspector({ type: "edge", id: edge.id })
            }
            onPaneClick={clearSelection}
            onMove={(_event, viewport) => setZoom(viewport.zoom)}
            onInit={(instance) => setZoom(instance.getZoom())}
            nodesConnectable={false}
            deleteKeyCode={null}
            multiSelectionKeyCode={null}
            minZoom={0.25}
            maxZoom={1.6}
            fitView
            fitViewOptions={fitOptions}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.35} />
          </ReactFlow>
          <div className="setup-graph-toolbar">
            <CanvasButton label="Zoom out" onClick={() => void zoomOut()}>
              <Minus />
            </CanvasButton>
            <span
              className="setup-zoom"
              aria-label={`Zoom ${Math.round(zoom * 100)} percent`}
            >
              {Math.round(zoom * 100)}%
            </span>
            <CanvasButton label="Zoom in" onClick={() => void zoomIn()}>
              <Plus />
            </CanvasButton>
            <span className="setup-toolbar-divider" />
            <CanvasButton
              label="Fit canvas"
              onClick={() => void fitView(fitOptions)}
            >
              <Maximize />
            </CanvasButton>
          </div>
          <div className="setup-graph-hint">
            <CircleHelp aria-hidden className="size-3.5" /> Drag to pan · Scroll
            to zoom
          </div>
        </section>

        {inspecting && (
          <aside
            className="setup-inspector no-drag"
            aria-labelledby="connection-inspector-title"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.defaultPrevented) {
                event.stopPropagation();
                closeInspector();
              }
            }}
          >
            <div className="setup-rail-heading">
              <h2
                id="connection-inspector-title"
                className="text-sm font-semibold"
              >
                {selectedEdge
                  ? "Link details"
                  : selectedAccount
                    ? "Account settings"
                    : "Node details"}
              </h2>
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
            <div
              className="setup-inspector-content"
              key={inspector && `${inspector.type}:${inspector.id}`}
            >
              {selectedNode && (
                <ModuleDetails
                  kind={selectedNode.data.kind}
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
                  onRemove={requestRemoval}
                  onManageAccount={manageAccount}
                />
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
                  {providerKinds.includes(selectedAccount.id as NodeKind) &&
                    nodes.some((node) => node.id === selectedAccount.id) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mb-3"
                        onClick={() =>
                          select(selectedAccount.id as ProviderKind)
                        }
                      >
                        <ArrowLeft /> Back to node
                      </Button>
                    )}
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
        <aside
          className="setup-library no-drag"
          aria-labelledby="connection-library-title"
        >
          <div className="setup-rail-heading">
            <h2 id="connection-library-title" className="text-sm font-semibold">
              Connection library
            </h2>
          </div>
          <div className="setup-inspector-content">
            <div className="relative mb-4">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Search connections"
                placeholder="Search connections"
                ref={search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-8"
              />
            </div>
            {accounts.pending && !selectedAccount && (
              <div className="mb-4 grid gap-2 rounded-md border p-2">
                <p role="status" className="text-xs text-muted-foreground">
                  Finish authorization in your browser.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={accounts.busy}
                  onClick={() => void accounts.cancelSetup()}
                >
                  Cancel setup
                </Button>
              </div>
            )}
            {accounts.message && !selectedAccount && (
              <StatusMessage
                message={accounts.message}
                className="mb-4 flex items-center gap-2 rounded-md border p-2 text-xs"
              />
            )}
            <Library
              nodes={nodes}
              query={query}
              connectors={accounts.connectors}
              onAdd={add}
              onSelect={select}
              onManageAccount={manageAccount}
            />
          </div>
        </aside>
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

function CanvasButton({
  label,
  children,
  onClick,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Library({
  nodes,
  query,
  connectors,
  onAdd,
  onSelect,
  onManageAccount,
}: {
  nodes: SetupNode[];
  query: string;
  connectors: Connector[];
  onAdd: (kind: AddableKind) => void;
  onSelect: (kind: NodeKind) => void;
  onManageAccount: (id: string) => void;
}) {
  const groups = [
    { title: "Connectors", items: providers },
    { title: "Views", items: views },
  ];
  const normalized = query.trim().toLowerCase();
  const matching = groups.map(({ title, items }) => ({
    title,
    items: items.filter((kind) =>
      `${moduleInfo[kind].title} ${moduleInfo[kind].subtitle}`
        .toLowerCase()
        .includes(normalized),
    ),
  }));
  const otherConnections = connectors.filter(
    (app) =>
      !providers.some((id) => id === app.id) &&
      `${app.name} ${app.description}`.toLowerCase().includes(normalized),
  );
  return (
    <div className="grid grid-cols-1 gap-5">
      {!otherConnections.length &&
        matching.every(({ items }) => !items.length) && (
          <p role="status" className="text-sm text-muted-foreground">
            No connections or modules match your search.
          </p>
        )}
      {matching
        .filter(({ items }) => items.length > 0)
        .map(({ title, items }) => (
          <section key={title} className="grid grid-cols-1 gap-2">
            <h2 className="text-xs font-semibold text-muted-foreground">
              {title}
            </h2>
            {items.map((kind) => {
              const info = moduleInfo[kind];
              const hasNode = nodes.some((node) => node.id === kind);
              return (
                <Button
                  key={kind}
                  variant="outline"
                  className="setup-library-item"
                  aria-label={`${hasNode ? "Select" : "Add"} ${info.title}`}
                  draggable={!hasNode}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "copy";
                    event.dataTransfer.setData(dragType, kind);
                  }}
                  onClick={() => (hasNode ? onSelect(kind) : onAdd(kind))}
                >
                  <ModuleIcon kind={kind} />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm">{info.title}</span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {info.subtitle}
                    </span>
                  </span>
                  {hasNode ? (
                    <Check aria-hidden className="text-success" />
                  ) : (
                    <Plus aria-hidden className="text-muted-foreground" />
                  )}
                </Button>
              );
            })}
          </section>
        ))}
      {!!otherConnections.length && (
        <section className="grid grid-cols-1 gap-2" aria-label="Other connections">
          <h3 className="text-xs font-semibold text-muted-foreground">
            Other connections
          </h3>
          {otherConnections.map((app) => {
            const brand = getBrand(app.id);
            return (
              <Button
                key={app.id}
                variant="outline"
                className="setup-library-item"
                aria-label={`Manage ${app.name}`}
                onClick={() => onManageAccount(app.id)}
              >
                <IconTile>
                  {brand.logo ? (
                    <img src={brand.logo} alt="" />
                  ) : (
                    <brand.icon />
                  )}
                </IconTile>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm">{app.name}</span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {brand.tagline}
                  </span>
                </span>
                <ArrowRight aria-hidden className="text-muted-foreground" />
              </Button>
            );
          })}
        </section>
      )}
    </div>
  );
}

const wireTitles: Record<WireKind, string> = {
  tools: "Tool access",
  storage: "Record storage",
  mapping: "Recipe mapping",
  projection: "View storage",
};

const wireDescriptions: Record<WireKind, string> = {
  tools: "The source can call tools exposed by the destination.",
  storage: "The connector stores its own typed records in the database.",
  mapping: "Saved recipes map records from the connector into the view.",
  projection:
    "The view stores its own entries or measurements in the database.",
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
      <div className="grid gap-1.5">
        <h3 className="font-heading text-lg font-semibold">
          {wireTitles[kind]}
        </h3>
        <p className="text-sm text-muted-foreground">
          {wireDescriptions[kind]}
        </p>
      </div>
      <dl className="grid gap-2">
        {(
          [
            ["Source", from],
            ["Destination", to],
          ] as const
        ).map(([label, endpoint]) => (
          <div key={label} className="grid gap-1">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>
              <Button
                variant="outline"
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
    </div>
  );
}

function ModuleDetails({
  kind,
  available,
  recipes,
  onSave,
  onRemoveRecipe,
  onRemove,
  onManageAccount,
}: {
  kind: NodeKind;
  available: ProviderKind[];
  recipes: Recipe[];
  onSave: (recipe: Recipe) => void;
  onRemoveRecipe: (id: string) => void;
  onRemove: (kind: AddableKind) => void;
  onManageAccount: (id: string) => void;
}) {
  const info = moduleInfo[kind];
  const isView = viewKinds.includes(kind);
  const isProvider = providerKinds.includes(kind);
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <ModuleIcon kind={kind} />
        <div>
          <h2 className="font-heading text-lg leading-tight font-semibold">
            {info.title}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {info.subtitle}
          </p>
        </div>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {info.detail}
      </p>
      {isProvider && (
        <>
          <Button variant="outline" onClick={() => onManageAccount(kind)}>
            Manage account <Settings2 aria-hidden />
          </Button>
          <Accordion
            type="single"
            collapsible
            defaultValue="fields"
            className="rounded-lg border p-1"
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
        </>
      )}
      {isView && (
        <Accordion
          type="single"
          collapsible
          defaultValue="recipes"
          className="rounded-lg border p-1"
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
      {(isProvider || isView) && (
        <Button
          className="justify-self-start"
          variant="destructive"
          size="sm"
          onClick={() => onRemove(kind as AddableKind)}
        >
          <Trash2 aria-hidden /> Remove from canvas
        </Button>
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

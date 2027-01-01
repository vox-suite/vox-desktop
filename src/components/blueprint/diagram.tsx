import { useEffect, useState, useMemo } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  MarkerType,
  Panel,
  useReactFlow,
  useNodesInitialized,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Plus, Minus, Scan, Trash2, Pencil, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type Step, typeset } from "@/features/blueprint/document";
import { useDrawing } from "@/features/blueprint/session";
import "@xyflow/react/dist/style.css";

type Block = Node<Step & { index: number }, "block">;
function BlockView({ data }: NodeProps<Block>) {
  const formula = useMemo(
    () => (data.math ? typeset(data.math) : ""),
    [data.math],
  );
  return (
    <div className="bp-block">
      <Handle type="target" position={Position.Left} />
      <div className="bp-id">
        STEP / {String(data.index + 1).padStart(2, "0")}
      </div>
      <strong>{data.label}</strong>
      {formula && (
        <div
          className="bp-math nowheel nodrag"
          dangerouslySetInnerHTML={{ __html: formula }}
        />
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { block: BlockView };
function ViewControls({ count }: { count: number }) {
  const flow = useReactFlow();
  const ready = useNodesInitialized();
  useEffect(() => {
    if (ready && count) void flow.fitView({ padding: 0.22, maxZoom: 1.15 });
  }, [ready, count, flow]);
  return (
    <Panel className="bp-tools" position="bottom-left">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Zoom out"
        onClick={() => void flow.zoomOut()}
      >
        <Minus />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Zoom in"
        onClick={() => void flow.zoomIn()}
      >
        <Plus />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Fit drawing"
        onClick={() => void flow.fitView({ padding: 0.22, maxZoom: 1.15 })}
      >
        <Scan />
      </Button>
    </Panel>
  );
}
export function Diagram({ edit }: { edit: (step: Step) => void }) {
  const { document: store, drawing, selected } = useDrawing();
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const [edgeId, setEdge] = useState<string | null>(null);
  // Flow needs its measured dimensions back on every controlled node update.
  const [sizes, setSizes] = useState<
    Record<string, { width: number; height: number }>
  >({});
  const { steps, links } = drawing;
  const step = steps.find((s) => s.id === selected);
  const nodes = useMemo(
    () =>
      steps.map((s, index): Block => ({
        id: s.id,
        type: "block",
        measured: sizes[s.id],
        data: { ...s, index },
        ariaLabel: "Step " + (index + 1) + ", " + s.label,
        selected: s.id === selected,
        position:
          drag?.id === s.id ? { x: drag.x, y: drag.y } : { x: s.x, y: s.y },
      })),
    [steps, drag, selected, sizes],
  );
  const edges = links.map(({ from, to }) => ({
    id: from + ":" + to,
    source: from,
    target: to,
    type: "smoothstep",
    selected: !step && edgeId === from + ":" + to,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 17,
      height: 17,
      color: "var(--bp-line)",
    },
  }));
  const edge = edges.find((e) => e.selected);
  function remove() {
    if (step) store.apply([{ kind: "remove", id: step.id }]);
    else if (edge) {
      store.apply([{ kind: "disconnect", from: edge.source, to: edge.target }]);
      setEdge(null);
    }
  }
  return (
    <div
      className="absolute inset-0"
      onKeyDown={(e) => {
        if ((e.target as Element).closest("input,button,select")) return;
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          remove();
        }
        if (e.key === "Escape" && (step || edge)) {
          e.preventDefault();
          store.select(null);
          setEdge(null);
        }
        if (e.key === "Enter" && step) {
          e.preventDefault();
          edit(step);
        }
      }}
    >
      <ReactFlow<Block>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        minZoom={0.08}
        maxZoom={2.5}
        multiSelectionKeyCode={null}
        deleteKeyCode={null}
        fitView
        fitViewOptions={{ maxZoom: 1.15, padding: 0.22 }}
        onNodeClick={(_, n) => {
          setEdge(null);
          store.select(n.id);
        }}
        onNodeDoubleClick={(_, n) => edit(n.data)}
        onPaneClick={() => {
          setEdge(null);
          store.select(null);
        }}
        onEdgeClick={(_, e) => {
          store.select(null);
          setEdge(e.id);
        }}
        onConnect={({ source, target }) =>
          store.apply([{ kind: "connect", from: source, to: target }])
        }
        onNodeDragStart={(_, n) => {
          store.invalidate();
          store.select(n.id);
          setEdge(null);
        }}
        onNodeDrag={(_, n) => setDrag({ id: n.id, ...n.position })}
        onNodeDragStop={(_, n) => {
          setDrag(null);
          store.apply([{ kind: "move", id: n.id, ...n.position }], n.id);
        }}
        onNodesChange={(changes) => {
          const dimensions = changes.filter((c) => c.type === "dimensions");
          if (dimensions.length) {
            setSizes((previous) => {
              const next = { ...previous };
              for (const c of dimensions) {
                if (c.dimensions) next[c.id] = c.dimensions;
              }
              return next;
            });
          }
          for (const c of changes) {
            if (c.type === "select" && c.selected) {
              store.select(c.id);
              setEdge(null);
            }
            if (
              c.type === "position" &&
              c.position &&
              c.dragging === false &&
              !drag
            )
              store.apply([{ kind: "move", id: c.id, ...c.position }]);
          }
        }}
        onEdgesChange={(changes) => {
          for (const c of changes)
            if (c.type === "select" && c.selected) {
              store.select(null);
              setEdge(c.id);
            }
        }}
      >
        <ViewControls count={steps.length} />
        {step && (
          <Panel className="bp-tools" position="top-center">
            <Button variant="ghost" size="sm" onClick={() => edit(step)}>
              <Pencil />
              Edit step
            </Button>
            {steps.length > 1 && (
              <select
                className="bp-connect"
                aria-label="Connect to"
                value=""
                onChange={(e) =>
                  store.apply([
                    { kind: "connect", from: step.id, to: e.target.value },
                  ])
                }
              >
                <option disabled value="">
                  Connect to…
                </option>
                {steps
                  .filter((s) => s.id !== step.id)
                  .map((s) => (
                    <option
                      key={s.id}
                      value={s.id}
                      disabled={links.some(
                        (l) => l.from === step.id && l.to === s.id,
                      )}
                    >
                      {s.label}
                    </option>
                  ))}
              </select>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Remove step"
              onClick={remove}
            >
              <Trash2 />
            </Button>
          </Panel>
        )}
        {edge && (
          <Panel className="bp-tools" position="top-center">
            <Button variant="ghost" size="sm" onClick={remove}>
              <Unlink />
              Disconnect
            </Button>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}

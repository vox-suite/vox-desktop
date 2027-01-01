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
import { Plus, Minus, Scan } from "lucide-react";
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
export function Diagram() {
  const { document: store, drawing, selected } = useDrawing();
  // Flow needs its measured dimensions back on every controlled node update.
  const [sizes, setSizes] = useState<
    Record<string, { width: number; height: number }>
  >({});
  const { steps, links } = drawing;
  const nodes = useMemo(
    () =>
      steps.map((s, index): Block => ({
        id: s.id,
        type: "block",
        measured: sizes[s.id],
        data: { ...s, index },
        ariaLabel: "Step " + (index + 1) + ", " + s.label,
        selected: s.id === selected,
        position: { x: s.x, y: s.y },
      })),
    [steps, selected, sizes],
  );
  const edges = links.map(({ from, to }) => ({
    id: from + ":" + to,
    source: from,
    target: to,
    type: "smoothstep",
    selectable: false,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 17,
      height: 17,
      color: "var(--bp-line)",
    },
  }));
  return (
    <div
      className="absolute inset-0"
      onKeyDown={(e) => {
        if (e.key === "Escape") store.select(null);
      }}
    >
      <ReactFlow<Block>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        minZoom={0.08}
        maxZoom={2.5}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesReconnectable={false}
        multiSelectionKeyCode={null}
        deleteKeyCode={null}
        fitView
        fitViewOptions={{ maxZoom: 1.15, padding: 0.22 }}
        onNodeClick={(_, n) => store.select(n.id)}
        onPaneClick={() => store.select(null)}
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
          for (const c of changes)
            if (c.type === "select" && c.selected) store.select(c.id);
        }}
      >
        <ViewControls count={steps.length} />
      </ReactFlow>
    </div>
  );
}

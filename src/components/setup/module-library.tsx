import { Blocks, Check, LockKeyhole, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { WorkspaceState } from "@/components/ui/workspace-state";
import { ModuleIcon } from "./setup-node";
import {
  moduleFamily,
  type ModuleDefinition,
  type SetupNode,
} from "./setup-model";

export const dragType = "application/x-vox-setup-node";
export function ModuleLibrary({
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

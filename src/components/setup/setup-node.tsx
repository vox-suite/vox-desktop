import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Activity,
  AudioLines,
  CalendarDays,
  Database,
  Route,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon-tile";
import spotifyLogo from "@/assets/brands/spotify.svg";
import playstationLogo from "@/assets/brands/playstation.svg";
import { moduleInfo, type NodeKind, type SetupNode } from "./setup-model";

const icons = {
  agent: AudioLines,
  orchestrator: Route,
  database: Database,
  timeline: CalendarDays,
  pulse: Activity,
};

export function ModuleIcon({ kind }: { kind: NodeKind }) {
  if (kind === "spotify" || kind === "playstation") {
    return (
      <IconTile>
        <img alt="" src={kind === "spotify" ? spotifyLogo : playstationLogo} />
      </IconTile>
    );
  }
  const Icon = icons[kind];
  const tone =
    kind === "orchestrator"
      ? "routing"
      : kind === "database"
        ? "storage"
        : kind;
  return (
    <IconTile tone={tone}>
      <Icon />
    </IconTile>
  );
}

export function SetupModuleNode({ data, selected }: NodeProps<SetupNode>) {
  const { kind } = data;
  const info = moduleInfo[kind];
  return (
    <Card className="setup-module" data-selected={selected}>
      <div className="flex items-center gap-3">
        <ModuleIcon kind={kind} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{info.title}</div>
          <div className="truncate text-xs text-muted-foreground">
            {info.subtitle}
          </div>
        </div>
      </div>
      {kind !== "agent" && kind !== "database" && kind !== "orchestrator" && (
        <Handle
          type="target"
          id="left"
          position={Position.Left}
          isConnectable={false}
        />
      )}
      {kind === "orchestrator" && (
        <Handle
          type="target"
          id="top"
          position={Position.Top}
          isConnectable={false}
        />
      )}
      {kind === "database" ? (
        <Handle
          type="target"
          id="right-in"
          position={Position.Right}
          isConnectable={false}
        />
      ) : kind === "orchestrator" ? (
        <Handle
          type="source"
          id="right"
          position={Position.Right}
          isConnectable={false}
        />
      ) : (
        <>
          <Handle
            type="source"
            id="down"
            position={Position.Bottom}
            isConnectable={false}
          />
          {(kind === "spotify" || kind === "playstation") && (
            <Handle
              type="source"
              id="right"
              position={Position.Right}
              isConnectable={false}
            />
          )}
        </>
      )}
    </Card>
  );
}

import { useEffect, useState } from "react";
import {
  BaseEdge,
  Handle,
  Position,
  getBezierPath,
  getSmoothStepPath,
  type EdgeProps,
  type NodeProps,
} from "@xyflow/react";
import {
  Activity,
  AudioLines,
  CalendarDays,
  BriefcaseBusiness,
  Mail,
  Database,
  Route,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon-tile";
import { VoxLogo } from "@/components/vox-logo";
import spotifyLogo from "@/assets/brands/spotify.svg";
import playstationLogo from "@/assets/brands/playstation.svg";
import {
  moduleInfo,
  nodeFamily,
  portSide,
  type SetupEdge,
  type NodeKind,
  type SetupNode,
} from "./setup-model";
import { subscribeCanvasEdge } from "./canvas-activity";

const icons = {
  agent: AudioLines,
  orchestrator: Route,
  database: Database,
  timeline: CalendarDays,
  pulse: Activity,
  google_calendar: CalendarDays,
  gmail: Mail,
  devrev: BriefcaseBusiness,
};

const statusText = {
  linked: "Linked",
  unlinked: "Account needed",
  syncing: "Syncing",
  failed: "Sync failed",
  unavailable: "Setup unavailable",
} satisfies Record<NonNullable<SetupNode["data"]["status"]>, string>;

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
        : kind === "google_calendar" || kind === "gmail" || kind === "devrev"
          ? "neutral"
          : kind;
  return (
    <IconTile tone={tone}>
      <Icon />
    </IconTile>
  );
}

export function SetupModuleNode({ data, selected }: NodeProps<SetupNode>) {
  const { kind, parents, status } = data;
  const family = nodeFamily[kind];
  const info = moduleInfo[kind];
  const portPosition =
    portSide(kind) === "left" ? Position.Left : Position.Right;
  const subtitle = status
    ? statusText[status]
    : parents.length && family === "module"
      ? parents.map((parent) => moduleInfo[parent].title).join(", ")
      : info.subtitle;

  return (
    <Card
      className="setup-module"
      data-kind={kind}
      data-family={family}
      data-selected={selected}
      title={info.title}
    >
      {kind === "agent" ? (
        <>
          <VoxLogo animated size={70} speed={0.6} />
          <div className="setup-agent-label">{info.title}</div>
        </>
      ) : (
        <>
          <ModuleIcon kind={kind} />
          <div className="setup-module-copy">
            <div className="setup-module-title truncate">{info.title}</div>
            <div
              className="setup-module-subtitle truncate"
              data-status={status}
              title={subtitle}
            >
              {subtitle}
            </div>
          </div>
        </>
      )}
      <Handle
        type="source"
        position={
          portPosition === Position.Left ? Position.Right : Position.Left
        }
        id="passive"
        className="setup-node-passive"
        isConnectable={false}
        aria-hidden
      />
      <Handle
        type="source"
        position={portPosition}
        id="port"
        className="setup-node-port"
        isConnectable={false}
        aria-hidden
      />
    </Card>
  );
}

export function SetupWire(props: EdgeProps<SetupEdge>) {
  const [activity, setActivity] = useState<string>();
  const { source, target } = props;
  useEffect(
    () =>
      subscribeCanvasEdge(source, target, (id) => {
        setActivity((current) => current ?? id);
      }),
    [source, target],
  );

  const {
    id,
    interactionWidth,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  } = props;
  const facing =
    sourcePosition !== targetPosition &&
    (sourcePosition === Position.Right
      ? sourceX <= targetX
      : sourceX >= targetX);
  const direction = sourceX < targetX ? 1 : -1;
  const turn = 22 * direction;
  const bypass = props.data?.bypassY;
  const [directPath] = facing
    ? getBezierPath(props)
    : getSmoothStepPath({ ...props, borderRadius: 10, offset: 15 });
  const path =
    bypass === undefined
      ? directPath
      : `M ${sourceX} ${sourceY}
         C ${sourceX + turn} ${sourceY}, ${sourceX + turn} ${bypass}, ${sourceX + turn * 2} ${bypass}
         H ${targetX - turn * 2}
         C ${targetX - turn} ${bypass}, ${targetX - turn} ${targetY}, ${targetX} ${targetY}`;

  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={interactionWidth} />
      {activity && (
        <path
          key={activity}
          className="setup-wire-write"
          d={path}
          pathLength={100}
          aria-hidden
          onAnimationEnd={() => setActivity(undefined)}
        />
      )}
    </>
  );
}

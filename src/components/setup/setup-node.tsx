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
  Database,
  Gamepad2,
  GitBranch,
  Route,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon-tile";
import { VoxLogo } from "@/components/vox-logo";
import devrevLogo from "@/assets/brands/devrev.svg";
import gmailLogo from "@/assets/brands/gmail.svg";
import googleCalendarLogo from "@/assets/brands/google-calendar.svg";
import youtubeLogo from "@/assets/brands/youtube.svg";
import spotifyLogo from "@/assets/brands/spotify.svg";
import playstationLogo from "@/assets/brands/playstation.svg";
import {
  isProvider,
  moduleInfo,
  nodeFamily,
  portSide,
  type Operation,
  type SetupEdge,
  type NodeKind,
  type ProviderKind,
  type SetupNode,
} from "./setup-model";
import { subscribeCanvasEdge } from "./canvas-activity";

const icons = {
  agent: AudioLines,
  orchestrator: Route,
  database: Database,
  timeline: CalendarDays,
  pulse: Activity,
};

const providerIcons: Record<ProviderKind, string | LucideIcon> = {
  spotify: spotifyLogo,
  playstation: playstationLogo,
  google_calendar: googleCalendarLogo,
  gmail: gmailLogo,
  devrev: devrevLogo,
  youtube: youtubeLogo,
  github: GitBranch,
  steam: Gamepad2,
  strava: Activity,
};

const statusText = {
  linked: "Linked",
  unlinked: "Account needed",
  syncing: "Syncing",
  failed: "Sync failed",
  unavailable: "Setup unavailable",
} satisfies Record<NonNullable<SetupNode["data"]["status"]>, string>;

export function ModuleIcon({ kind }: { kind: NodeKind }) {
  if (isProvider(kind)) {
    const Icon = providerIcons[kind];
    return (
      <IconTile>
        {typeof Icon === "string" ? (
          <img
            alt=""
            className={kind === "devrev" ? "dark:invert" : undefined}
            src={Icon}
          />
        ) : (
          <Icon />
        )}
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
  const [activity, setActivity] = useState<{ id: string; edgeId: string; operation: Operation }>();
  const { data } = props;
  const rules = data?.rules;
  useEffect(() => {
    if (!rules?.length) return;
    return subscribeCanvasEdge(rules, (event) => {
      setActivity((current) => current ?? event);
    });
  }, [rules]);
  useEffect(() => {
    if (!activity) return;
    const timer = window.setTimeout(() => setActivity(undefined), 1_600);
    return () => window.clearTimeout(timer);
  }, [activity]);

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
  const shown = data?.operations ?? [];
  const segmentLength = 100 / shown.length;
  const active = activity && rules?.some((rule) =>
    rule.id === activity.edgeId && rule.operations.includes(activity.operation),
  );

  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={interactionWidth} style={{ stroke: "transparent" }} />
      {shown.map((operation, index) => (
        <path
          key={operation}
          className="setup-wire-permission"
          data-wire={operation}
          d={path}
          pathLength={100}
          strokeDasharray={`${segmentLength} ${100 - segmentLength}`}
          strokeDashoffset={-index * segmentLength}
          aria-hidden
        />
      ))}
      {active && (
        <path
          key={activity.id}
          className="setup-wire-activity"
          data-wire={activity.operation}
          d={path}
          pathLength={100}
          aria-hidden
        />
      )}
    </>
  );
}

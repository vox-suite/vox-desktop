import { NodeStatus } from "./connection-status";
import { useEffect, useState, type CSSProperties } from "react";
import {
  BaseEdge,
  getBezierPath,
  getSmoothStepPath,
  Handle,
  Position,
  type EdgeProps,
  type NodeProps,
} from "@xyflow/react";
import {
  Activity,
  Stamp,
  BrainCircuit,
  ContactRound,
  PanelsTopLeft,
  AudioWaveform,
  AudioLines,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarSearch,
  CalendarSync,
  CirclePlay,
  Clapperboard,
  ClipboardCheck,
  ClipboardCopy,
  ClipboardList,
  ListTodo,
  Clock,
  Database,
  Dumbbell,
  FileSpreadsheet,
  Film,
  FolderCheck,
  Gamepad,
  Gamepad2,
  Blocks,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  HeartPulse,
  History,
  Hourglass,
  Inbox,
  Joystick,
  ListChecks,
  ListMusic,
  MailCheck,
  Mails,
  MonitorCheck,
  Music,
  Pencil,
  Radio,
  Route,
  Timer,
  TimerReset,
  Trophy,
  Upload,
  Video,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon-tile";
import { VoxLogo } from "@/components/vox-logo";
import { BrandMark } from "@/components/connected-apps/brand-mark";
import { getBrand } from "@/components/connected-apps/brands";
import githubLogo from "@/assets/brands/github.svg";
import gmailLogo from "@/assets/brands/gmail.svg";
import googleCalendarLogo from "@/assets/brands/google-calendar.svg";
import youtubeLogo from "@/assets/brands/youtube.svg";
import spotifyLogo from "@/assets/brands/spotify.svg";
import playstationLogo from "@/assets/brands/playstation.svg";
import {
  capabilityId,
  moduleFamily,
  portSide,
  type ModuleDefinition,
  type SetupEdge,
  type SetupNode,
} from "./setup-model";
import { subscribeCanvasEdge, type CanvasActivity } from "./canvas-activity";

const icons: Record<string, string | LucideIcon> = {
  kram: Stamp,
  home: PanelsTopLeft,
  agent: AudioLines,
  agent_identity: ContactRound,
  model: BrainCircuit,
  orchestrator: Route,
  database: Database,
  timeline: CalendarDays,
  spotify: spotifyLogo,
  playstation: playstationLogo,
  google_calendar: googleCalendarLogo,
  gmail: gmailLogo,
  youtube: youtubeLogo,
  github: githubLogo,
  steam: Gamepad2,
  strava: Activity,
};

const functionIcons: Record<string, LucideIcon> = {
  stamp: Stamp,
  "panels-top-left": PanelsTopLeft,
  "audio-waveform": AudioWaveform,
  "calendar-check": CalendarCheck,
  "calendar-days": CalendarDays,
  "calendar-plus": CalendarPlus,
  "calendar-range": CalendarRange,
  "calendar-search": CalendarSearch,
  "calendar-sync": CalendarSync,
  "circle-play": CirclePlay,
  clapperboard: Clapperboard,
  "clipboard-check": ClipboardCheck,
  "clipboard-copy": ClipboardCopy,
  "clipboard-list": ClipboardList,
  "list-todo": ListTodo,
  clock: Clock,
  database: Database,
  dumbbell: Dumbbell,
  "file-spreadsheet": FileSpreadsheet,
  film: Film,
  "folder-check": FolderCheck,
  gamepad: Gamepad,
  "gamepad-2": Gamepad2,
  "git-branch": GitBranch,
  "git-commit-horizontal": GitCommitHorizontal,
  "git-pull-request": GitPullRequest,
  "heart-pulse": HeartPulse,
  history: History,
  hourglass: Hourglass,
  inbox: Inbox,
  joystick: Joystick,
  "list-checks": ListChecks,
  "list-music": ListMusic,
  "mail-check": MailCheck,
  mails: Mails,
  "monitor-check": MonitorCheck,
  music: Music,
  pencil: Pencil,
  radio: Radio,
  route: Route,
  timer: Timer,
  "timer-reset": TimerReset,
  trophy: Trophy,
  upload: Upload,
  video: Video,
};

export function FunctionIcon({ icon }: { icon?: string }) {
  const Icon =
    icon && Object.hasOwn(functionIcons, icon) ? functionIcons[icon] : Blocks;
  return <Icon data-function-icon={icon} aria-hidden />;
}

export function ModuleIcon({ module }: { module: ModuleDefinition }) {
  const { id } = module;
  if (id === "devrev" || id === "meetings")
    return <BrandMark brand={getBrand(id)} className="size-9 rounded-md" />;
  const Icon = Object.hasOwn(icons, id) ? icons[id] : Blocks;
  const tone =
    id === "orchestrator"
      ? "routing"
      : id === "database"
        ? "storage"
        : undefined;
  return (
    <IconTile tone={tone}>
      {typeof Icon === "string" ? (
        <img
          alt=""
          className={id === "github" ? "dark:invert" : undefined}
          src={Icon}
        />
      ) : (
        <Icon />
      )}
    </IconTile>
  );
}

export function SetupModuleNode({ id, data, selected }: NodeProps<SetupNode>) {
  const { module, status, capabilities } = data;
  const family = moduleFamily(module);
  const portPosition =
    portSide(module) === "left" ? Position.Left : Position.Right;

  return (
    <Card
      className="setup-module"
      data-kind={module.id}
      data-family={family}
      data-status={status}
      title={module.label + " · " + module.description}
      data-selected={selected}
      data-trace-target={id}
    >
      {module.setup?.kind === "chat" ? (
        <>
          <VoxLogo size={90} />
          <div className="setup-agent-label">{module.label}</div>
        </>
      ) : (
        <>
          <ModuleIcon module={module} />
          <div className="setup-module-copy">
            <div className="setup-module-title truncate">{module.label}</div>
            <div
              className="setup-module-subtitle truncate"
              data-status={status}
            >
              {status ? <NodeStatus status={status} /> : module.description}
            </div>
          </div>
        </>
      )}
      {capabilities.length > 0 && (
        <ul
          className="setup-aperture"
          aria-label={`${module.label} capabilities`}
        >
          {capabilities.map(({ id: tool, kind, label, icon, operation }) => (
            <li
              key={`${kind}:${tool}`}
              data-trace-target={capabilityId(id, kind, tool)}
              data-operation={operation}
            >
              <FunctionIcon icon={icon} />{" "}
              <span className="truncate">{label}</span>
            </li>
          ))}
        </ul>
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
  const { id, data, interactionWidth } = props;
  const [activity, setActivity] = useState<CanvasActivity>();
  const rules = data?.rules;
  const onSpotifyWrite = data?.onSpotifyWrite;
  useEffect(() => {
    if (!rules?.length) return;
    return subscribeCanvasEdge(rules, (event) => {
      if (
        onSpotifyWrite &&
        event.operation === "write" &&
        rules.some(
          (rule) => rule.id === event.edgeId && rule.resource === "playback",
        )
      )
        onSpotifyWrite(event.count);
      setActivity((current) => current ?? event);
    });
  }, [rules, onSpotifyWrite]);
  useEffect(() => {
    if (!activity) return;
    const timer = window.setTimeout(() => setActivity(undefined), 700);
    return () => window.clearTimeout(timer);
  }, [activity]);

  if (!data) return null;
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition } =
    props;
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
  const shown = data.operations;
  const segmentLength = 100 / shown.length;
  const active =
    activity &&
    rules?.some(
      (rule) =>
        rule.id === activity.edgeId &&
        rule.operations.includes(activity.operation),
    );

  const playbackWrite =
    active && data.playbackFlow === "write" && activity.operation === "write";

  return (
    <g
      data-playback-flow={data.playbackFlow}
      style={{ "--setup-wire-color": data.wire.color } as CSSProperties}
    >
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={interactionWidth}
        style={{ stroke: "transparent" }}
      />
      {shown.map((operation, index) => (
        <path
          key={operation}
          className="setup-wire-permission"
          data-wire={operation}
          data-trace-target={id}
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
          data-playback-write={playbackWrite || undefined}
          data-wire={activity.operation}
          d={path}
          pathLength={100}
          aria-hidden
        />
      )}
      {playbackWrite && (
        <PlaybackPacket
          key={`packet:${activity.id}`}
          path={path}
          label={
            activity.count === undefined
              ? "Playback saved"
              : `${activity.count} ${activity.count === 1 ? "record" : "records"}`
          }
        />
      )}
      {data.deliveryPulse !== undefined && (
        <PlaybackPacket
          key={data.deliveryPulse}
          path={path}
          label="Delivered"
        />
      )}
    </g>
  );
}

function PlaybackPacket({ path, label }: { path: string; label: string }) {
  return (
    <g className="setup-playback-packet" aria-hidden="true">
      <animateMotion
        path={path}
        begin="indefinite"
        dur="650ms"
        fill="freeze"
        ref={startPlaybackPacket}
      />
      <circle r={3.5} />
      <text y={-11} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

function startPlaybackPacket(motion: SVGElement | null) {
  if (motion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    (motion as SVGAnimationElement).beginElement?.();
}

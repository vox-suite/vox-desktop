import type { Edge, Node, XYPosition } from "@xyflow/react";

export type Operation = string;
export const operationLabels: Record<string, string> = {
  read: "Read",
  write: "Write",
  delete: "Delete",
  invoke: "Invoke",
  publish: "Publish",
  subscribe: "Subscribe",
};

export function operationLabel(operation: Operation) {
  return Object.hasOwn(operationLabels, operation)
    ? operationLabels[operation]
    : operation.replaceAll("_", " ");
}

export type ModuleSetup = {
  kind: string;
  field?: string | null;
  label?: string | null;
  accept?: string | null;
  help?: string | null;
  help_url?: string | null;
  help_url_label?: string | null;
  addons?: string[] | null;
  max_bytes?: number | null;
};

export type ModuleFunction = {
  id: string;
  label: string;
  purpose: string;
  icon?: string;
  operation?:
    | "read"
    | "project"
    | "sync"
    | "import"
    | "status"
    | "emit"
    | "create"
    | "update";
  input_schema?: string;
  output_schema?: string;
  export_id?: string | null;
  event_export?: string | null;
  model_access?:
    "none" | "linked_status" | "selected_account" | "display_selected_account";
};

export type ConnectorContract = {
  orchestrator: string[];
  sync_to_database: boolean;
};

export type ModuleDefinition = {
  contract?: ConnectorContract;
  id: string;
  label: string;
  description: string;
  kind: "core" | "connector" | "module";
  available: boolean;
  instance_id?: string | null;
  setup: ModuleSetup | null;
  resources: {
    name: string;
    label?: string;
    icon?: string;
    fields: Record<string, { type: string }>;
  }[];
  exports: {
    id: string;
    resource: string;
    schema?: string;
    fields: string[];
    purpose: string;
  }[];
  capabilities?: ModuleFunction[];
  inputs: { id: string; schema: string; purpose: string }[];
  slots: { id: string; capacity: number }[];
};

export type PermissionEdge = {
  id: string;
  from: string;
  to: string;
  kind: string;
  operations: Operation[];
  purpose: string;
  resource: string | null;
  instance_id: string | null;
  source_capability?: string;
};

export type Topology = {
  coverage: "partial" | "complete";
  modules: ModuleDefinition[];
  edges: PermissionEdge[];
};

export type SetupNode = Node<
  {
    module: ModuleDefinition;
    angle?: number;
    capabilities: (ModuleFunction & { kind: "resource" | "tool" })[];
    status?: "linked" | "unlinked" | "syncing" | "failed" | "unavailable";
  },
  "setup"
>;

export type SetupEdge = Edge<{
  from: ModuleDefinition;
  to: ModuleDefinition;
  kind: string;
  operations: Operation[];
  rules: PermissionEdge[];
  path: string;
  playbackFlow?: "write" | "delivery";
  deliveryPulse?: number;
  onSpotifyWrite?: (count: number | undefined) => void;
  wire: { key: string; label: string; color: string };
}>;

function nonempty(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function id(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9_-]*$/.test(value);
}

function nullableString(value: unknown) {
  return value == null || typeof value === "string";
}

function validSetup(value: unknown) {
  if (value === null) return true;
  if (!object(value)) return false;
  if (!id(value.kind)) return false;
  return (
    (value.kind !== "credential" || id(value.field)) &&
    [
      value.field,
      value.label,
      value.accept,
      value.help,
      value.help_url,
      value.help_url_label,
    ].every(nullableString) &&
    (value.addons == null ||
      (Array.isArray(value.addons) && value.addons.every(id))) &&
    (value.max_bytes == null ||
      (typeof value.max_bytes === "number" &&
        Number.isSafeInteger(value.max_bytes) &&
        value.max_bytes > 0))
  );
}

function isModule(value: unknown): value is ModuleDefinition {
  return (
    object(value) &&
    id(value.id) &&
    nonempty(value.label) &&
    typeof value.description === "string" &&
    (value.kind === "core" ||
      value.kind === "connector" ||
      value.kind === "module") &&
    typeof value.available === "boolean" &&
    nullableString(value.instance_id) &&
    validSetup(value.setup) &&
    (value.contract === undefined ||
      (object(value.contract) &&
        Array.isArray(value.contract.orchestrator) &&
        value.contract.orchestrator.every(id) &&
        typeof value.contract.sync_to_database === "boolean")) &&
    Array.isArray(value.resources) &&
    value.resources.every(
      (resource: unknown) =>
        object(resource) &&
        id(resource.name) &&
        (resource.label === undefined || nonempty(resource.label)) &&
        (resource.icon === undefined || id(resource.icon)) &&
        object(resource.fields) &&
        Object.values(resource.fields).every(
          (field) => object(field) && nonempty(field.type),
        ),
    ) &&
    Array.isArray(value.exports) &&
    value.exports.every(
      (port: unknown) =>
        object(port) &&
        id(port.id) &&
        id(port.resource) &&
        nullableString(port.schema) &&
        nonempty(port.purpose) &&
        Array.isArray(port.fields) &&
        port.fields.every(id),
    ) &&
    (value.capabilities === undefined ||
      (Array.isArray(value.capabilities) &&
        value.capabilities.every(
          (tool: unknown) =>
            object(tool) &&
            id(tool.id) &&
            nonempty(tool.label) &&
            nonempty(tool.purpose) &&
            (tool.icon === undefined || id(tool.icon)) &&
            (tool.operation === undefined ||
              [
                "read",
                "project",
                "sync",
                "import",
                "status",
                "emit",
                "create",
                "update",
              ].includes(String(tool.operation))) &&
            nullableString(tool.input_schema) &&
            nullableString(tool.output_schema) &&
            (tool.export_id == null || id(tool.export_id)) &&
            (tool.event_export == null || id(tool.event_export)) &&
            (tool.model_access === undefined ||
              [
                "none",
                "linked_status",
                "selected_account",
                "display_selected_account",
              ].includes(String(tool.model_access))),
        ) &&
        new Set(value.capabilities.map((tool) => tool.id)).size ===
          value.capabilities.length)) &&
    Array.isArray(value.inputs) &&
    value.inputs.every(
      (port: unknown) =>
        object(port) &&
        id(port.id) &&
        nonempty(port.schema) &&
        nonempty(port.purpose),
    ) &&
    Array.isArray(value.slots) &&
    value.slots.every(
      (slot: unknown) =>
        object(slot) &&
        id(slot.id) &&
        typeof slot.capacity === "number" &&
        Number.isSafeInteger(slot.capacity) &&
        slot.capacity > 0,
    )
  );
}

function isPermissionEdge(value: unknown): value is PermissionEdge {
  return (
    object(value) &&
    nonempty(value.id) &&
    id(value.from) &&
    id(value.to) &&
    id(value.kind) &&
    nonempty(value.purpose) &&
    Array.isArray(value.operations) &&
    value.operations.length > 0 &&
    value.operations.every(id) &&
    nullableString(value.resource) &&
    nullableString(value.instance_id) &&
    (value.source_capability === undefined || id(value.source_capability))
  );
}

export function parseTopology(value: unknown): Topology {
  if (
    !object(value) ||
    (value.coverage !== "partial" && value.coverage !== "complete") ||
    !Array.isArray(value.modules) ||
    !value.modules.every(isModule) ||
    !Array.isArray(value.edges) ||
    !value.edges.every(isPermissionEdge) ||
    new Set(value.edges.map(({ id }) => id)).size !== value.edges.length ||
    new Set(value.modules.map(({ id }) => id)).size !== value.modules.length
  ) {
    throw new Error("Invalid Connections topology response");
  }
  return {
    coverage: value.coverage,
    modules: value.modules,
    edges: value.edges,
  };
}

export type ModuleLinkInput = {
  source: { module: string; instance_id: string; export: string };
  target_module: string;
  input: string;
};

export type ModuleLink = ModuleLinkInput & { id: string };

export function parseModuleLinks(value: unknown): ModuleLink[] {
  if (
    !object(value) ||
    !Array.isArray(value.links) ||
    !value.links.every(
      (link) =>
        object(link) &&
        nonempty(link.id) &&
        id(link.target_module) &&
        id(link.input) &&
        object(link.source) &&
        id(link.source.module) &&
        id(link.source.export) &&
        nonempty(link.source.instance_id),
    )
  )
    throw new Error("Invalid module links response");
  return value.links as ModuleLink[];
}

export function compatibleExports(
  module: ModuleDefinition,
  catalog: readonly ModuleDefinition[],
  accounts: readonly {
    provider: string;
    instance_id: string;
    account_id: string;
    display_name: string | null;
  }[],
  active: readonly ModuleLink[],
) {
  const choices = new Map<
    string,
    { request: ModuleLinkInput; label: string }
  >();
  for (const source of catalog) {
    if (!source.available || source.id === module.id) continue;
    const instances = accounts
      .filter(({ provider }) => source.id === provider)
      .map(({ instance_id, account_id, display_name }) => ({
        id: instance_id,
        name: display_name || account_id,
      }));
    if (source.instance_id)
      instances.push({ id: source.instance_id, name: "" });

    for (const port of source.exports) {
      for (const input of module.inputs) {
        if (!port.schema || input.schema !== port.schema) continue;
        for (const instance of instances) {
          if (
            active.some(
              (link) =>
                link.input === input.id &&
                link.source.instance_id === instance.id &&
                link.source.export === port.id,
            )
          )
            continue;
          const request = {
            source: {
              module: source.id,
              instance_id: instance.id,
              export: port.id,
            },
            target_module: module.id,
            input: input.id,
          };
          choices.set(JSON.stringify(request), {
            request,
            label: [source.label, instance.name, exportLabel(source, port.id)]
              .filter(Boolean)
              .join(" · "),
          });
        }
      }
    }
  }
  return choices;
}

export const agentDialRadius = 152;
export const coreOrbitRadius = 197;
export const connectorOrbitRadius = 327;
const agentSize = 112;
const spotifyAngle = -42;

export function orbitPoint(radius: number, angle: number): XYPosition {
  const radians = (angle * Math.PI) / 180;
  return { x: radius * Math.cos(radians), y: radius * Math.sin(radians) };
}

const point = ({ x, y }: XYPosition) => `${x} ${y}`;

export function orbitArc(radius: number, angle: number, sweep: number) {
  return `A ${radius} ${radius} 0 ${Math.abs(sweep) > 180 ? 1 : 0} ${sweep > 0 ? 1 : 0} ${point(orbitPoint(radius, angle + sweep))}`;
}

export function exportLabel(module: ModuleDefinition, id: string) {
  const source = module.exports.find((port) => port.id === id)?.resource;
  const resource = module.resources.find(({ name }) => name === source);
  return resource ? resourceLabel(module, resource) : module.label;
}

export function resourceLabel(
  module: ModuleDefinition,
  resource: ModuleDefinition["resources"][number],
) {
  return (
    resource.label ??
    (module.id === "spotify" && resource.name === "playback"
      ? "Songs played"
      : resource.name
          .replaceAll(/[_-]/g, " ")
          .replace(/^./, (first) => first.toUpperCase()))
  );
}

function capabilities(
  module: ModuleDefinition,
): SetupNode["data"]["capabilities"] {
  return [
    ...(module.kind === "connector" && module.id !== "spotify"
      ? module.resources.map((resource) => ({
          id: resource.name,
          label: resourceLabel(module, resource),
          purpose: "Owned data",
          icon: resource.icon ?? "database",
          kind: "resource" as const,
        }))
      : []),
    ...(module.capabilities ?? []).map((tool) => ({
      ...tool,
      kind: "tool" as const,
    })),
  ];
}

export function capabilityId(module: string, kind: string, capability: string) {
  return `capability:${module}:${kind}:${capability}`;
}

function capabilityRouteId(
  module: string,
  capability: string,
  target: string,
  kind: string,
) {
  return `${capabilityId(module, "tool", capability)}:${target}:${kind}`;
}

export type AgentTrace =
  | { phase: "discover" }
  | {
      phase: "connector_event";
      module: string;
      capability: string;
      listener: string | null;
    }
  | {
      phase: "invoke";
      module: string;
      capability: string;
      fromAgent?: boolean;
    };

export function traceSteps(trace: AgentTrace, agent: string) {
  if (trace.phase === "connector_event") {
    const child = capabilityId(trace.module, "tool", trace.capability);
    return trace.listener
      ? [
          child,
          capabilityRouteId(
            trace.module,
            trace.capability,
            trace.listener,
            "event_delivery",
          ),
          trace.listener,
        ]
      : [trace.module, child];
  }
  const steps =
    trace.phase === "invoke" && trace.fromAgent === false
      ? ["orchestrator"]
      : [`${agent}:orchestrator:invocation`, "orchestrator"];
  if (trace.phase === "invoke") {
    const child = capabilityId(trace.module, "tool", trace.capability);
    if (trace.module !== "orchestrator") {
      steps.push(`orchestrator:${trace.module}:invocation`, trace.module);
    }
    steps.push(child);
  }
  return steps;
}

export const spotifyPlaybackEvent = "emit_songs_played_event";

function connectionWire(operations: Operation[]) {
  const color = operations.includes("invoke")
    ? "var(--vox-violet)"
    : operations.some((operation) =>
          ["write", "delete", "publish"].includes(operation),
        )
      ? "var(--vox-gold)"
      : "var(--vox-sky)";
  return {
    key: [...operations].sort().join("+"),
    label: operations.map(operationLabel).join(" + "),
    color,
  };
}

export function moduleFamily(module: ModuleDefinition) {
  return module.kind === "connector" ? "app" : module.kind;
}

function makeNode(
  module: ModuleDefinition,
  position: XYPosition,
  angle?: number,
): SetupNode {
  const agent = module.setup?.kind === "chat";
  const receiver = module.id === "timeline";
  return {
    id: module.id,
    type: "setup",
    position,
    origin: [0.5, 0.5],
    data: { module, angle, capabilities: capabilities(module) },
    ariaLabel: module.label,
    width: agent
      ? agentSize
      : receiver
        ? 108
        : module.kind === "core"
          ? 166
          : 194,
    height: agent ? agentSize : receiver ? 116 : 48,
    deletable: false,
  };
}

export function layoutNodes(modules: readonly ModuleDefinition[]): SetupNode[] {
  const agent = modules.find(({ setup }) => setup?.kind === "chat");
  const core = modules.filter(
    (module) => module !== agent && module.kind === "core",
  );
  const apps = modules.filter(({ kind }) => kind === "connector");
  const spotify = apps.findIndex(({ id }) => id === "spotify");
  if (spotify > 0) apps.unshift(...apps.splice(spotify, 1));
  const perimeter = modules.filter(({ kind }) => kind === "module");
  const innerRadius = Math.max(coreOrbitRadius, 33 * core.length);
  const appRadius = Math.max(
    innerRadius + connectorOrbitRadius - coreOrbitRadius,
    42 * apps.length - 36,
  );
  const coreAngles = { orchestrator: -120, model: 120, database: 0 };
  const used = new Set<number>();
  for (const { id } of core) {
    if (Object.hasOwn(coreAngles, id))
      used.add(coreAngles[id as keyof typeof coreAngles]);
  }
  const spareAngles = [-60, 60, 180, ...Object.values(coreAngles)].filter(
    (angle) => !used.has(angle),
  );
  return [
    ...(agent ? [makeNode(agent, { x: 0, y: 0 })] : []),
    ...core.map((module, index) => {
      const angle =
        core.length > 6
          ? -90 + (360 * index) / core.length
          : Object.hasOwn(coreAngles, module.id)
            ? coreAngles[module.id as keyof typeof coreAngles]
            : spareAngles.shift()!;
      return makeNode(module, orbitPoint(innerRadius, angle), angle);
    }),
    ...apps.map((module, index) => {
      const angle = spotifyAngle - (276 * index) / Math.max(1, apps.length - 1);
      return makeNode(module, orbitPoint(appRadius, angle), angle);
    }),
    ...perimeter.map((module, index) =>
      makeNode(module, {
        x: appRadius + 128,
        y: (index - (perimeter.length - 1) / 2) * 132,
      }),
    ),
  ];
}

function nodeRim(node: SetupNode, toward: XYPosition) {
  const { x, y } = node.position;
  const dx = toward.x - x;
  const dy = toward.y - y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return node.position;
  const scale =
    node.data.module.setup?.kind === "chat"
      ? agentSize / 2 / distance
      : 1 /
        Math.max(
          Math.abs(dx) / ((node.width ?? 0) / 2),
          Math.abs(dy) / ((node.height ?? 0) / 2),
        );
  return { x: x + dx * scale, y: y + dy * scale };
}

function curvedWire(source: SetupNode, target: SetupNode, bend: XYPosition) {
  return `M ${point(nodeRim(source, bend))} Q ${point(bend)} ${point(nodeRim(target, bend))}`;
}

function orbitalWire(source: SetupNode, target: SetupNode, lane: number) {
  const a = source.data.angle;
  const b = target.data.angle;
  const radius = (node: SetupNode) =>
    Math.hypot(node.position.x, node.position.y);
  const sweep =
    a !== undefined && b !== undefined ? ((b - a + 540) % 360) - 180 : 0;
  if (a !== undefined && b !== undefined && Math.abs(sweep) > 8) {
    const inner = radius(source);
    const outer = radius(target);
    const r =
      (inner + outer) / 2 + lane + (Math.abs(inner - outer) < 1 ? 40 : 0);
    const start = orbitPoint(r, a);
    const end = orbitPoint(r, b);
    return `M ${point(nodeRim(source, start))} L ${point(start)} ${orbitArc(r, a, sweep)} L ${point(nodeRim(target, end))}`;
  }
  const dx = target.position.x - source.position.x;
  const dy = target.position.y - source.position.y;
  const distance = Math.hypot(dx, dy) || 1;
  const bend = {
    x: (source.position.x + target.position.x) / 2 - (dy * lane * 2) / distance,
    y: (source.position.y + target.position.y) / 2 + (dx * lane * 2) / distance,
  };
  return curvedWire(source, target, bend);
}

export function graphEdges(
  nodes: SetupNode[],
  permissions: readonly PermissionEdge[],
): SetupEdge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const groups = new Map<string, PermissionEdge[]>();
  for (const rule of permissions) {
    if (!byId.has(rule.from) || !byId.has(rule.to)) continue;
    if (
      rule.source_capability &&
      !byId
        .get(rule.from)
        ?.data.capabilities.some(
          ({ kind, id }) => kind === "tool" && id === rule.source_capability,
        )
    )
      continue;
    const key = rule.source_capability
      ? capabilityRouteId(rule.from, rule.source_capability, rule.to, rule.kind)
      : `${rule.from}:${rule.to}:${rule.kind}`;
    const group = groups.get(key);
    if (group) group.push(rule);
    else groups.set(key, [rule]);
  }

  const lanes = new Map<string, number>();
  return Array.from(groups, ([id, rules]): SetupEdge => {
    const first = rules[0];
    const granted = [...new Set(rules.flatMap((rule) => rule.operations))];
    const source = byId.get(first.from)!;
    const target = byId.get(first.to)!;
    const { module: from } = source.data;
    const { module: to } = target.data;
    const projection =
      from.id === "spotify" &&
      to.id === "timeline" &&
      first.kind === "event_delivery" &&
      first.source_capability === spotifyPlaybackEvent
        ? byId.get("database")
        : undefined;
    const playbackWrite =
      from.id === "spotify" &&
      to.id === "database" &&
      first.kind === "storage" &&
      rules.some(
        ({ resource, operations }) =>
          resource === "playback" && operations.includes("write"),
      );
    const visualSource = projection ?? source;
    const pair = [visualSource.id, target.id].sort().join(":");
    const index = lanes.get(pair) ?? 0;
    lanes.set(pair, index + 1);
    const lane = Math.ceil(index / 2) * 23 * (index % 2 ? 1 : -1);

    return {
      id,
      source: from.id,
      target: to.id,
      ariaLabel: `${from.label} to ${to.label}, ${granted.map(operationLabel).join(", ")}`,
      data: {
        kind: first.kind,
        from,
        to,
        operations: granted,
        rules,
        playbackFlow: projection
          ? "delivery"
          : playbackWrite
            ? "write"
            : undefined,
        path: playbackWrite
          ? curvedWire(source, target, {
              x: Math.max(source.position.x, target.position.x) + 49,
              y: (source.position.y + target.position.y) / 2 - 7,
            })
          : projection
            ? `M ${projection.position.x + (projection.width ?? 0) / 2} ${projection.position.y}
                Q ${(projection.position.x + target.position.x) / 2} ${Math.max(projection.position.y, target.position.y) + 52}
                ${target.position.x - (target.width ?? 0) / 2} ${target.position.y}`
            : orbitalWire(visualSource, target, lane),
        wire: connectionWire(granted),
      },
      className: `setup-wire-${first.kind}`,
      type: "setup",
      deletable: false,
      interactionWidth: 14,
    };
  });
}

export function readCanvasModules(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const previous: unknown = JSON.parse(raw);
    if (Array.isArray(previous)) return previous.filter(id);
    return object(previous) && Array.isArray(previous.modules)
      ? previous.modules.filter(id)
      : [];
  } catch {
    return [];
  }
}

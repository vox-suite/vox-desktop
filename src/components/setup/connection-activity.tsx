import { AccountStatus } from "./connection-status";
import { useEffect, useState } from "react";
import { Activity, ChevronUp } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  subscribeAgentTrace,
  subscribeStorageActivity,
} from "./canvas-activity";
import {
  traceSteps,
  type SetupEdge,
  type ModuleDefinition,
} from "./setup-model";
import type { CoreAccount } from "./core-connector-accounts";

type Update = { id: number; label: string; at: number; module: string };
let sequence = 0;

export function ConnectionActivity({
  active,
  connected,
  routes,
  modules,
  accounts,
  onSelect,
}: {
  active: boolean;
  connected: boolean;
  routes: SetupEdge[];
  modules: ModuleDefinition[];
  accounts: CoreAccount[];
  onSelect: (id: string) => void;
}) {
  const [updates, setUpdates] = useState<Update[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!active) return;
    const add = (module: string, label: string) => {
      const item = { module, label, id: ++sequence, at: Date.now() };
      setUpdates((previous) => [item, ...previous.slice(0, 19)]);
    };
    const storage = subscribeStorageActivity((event) => {
      const edge = routes.find(
        (route) =>
          route.source === event.from &&
          route.target === event.to &&
          route.data?.rules.some(
            (rule) =>
              rule.id === event.edgeId &&
              rule.instance_id === event.instanceId &&
              rule.operations.includes(event.operation),
          ),
      );
      if (!edge?.data) return;
      const { from } = edge.data;
      const count = event.count;
      const action = event.operation === "write" ? "saved" : "deleted";
      add(
        from.id,
        `${from.label} · ${count ? count + " " : ""}${count === 1 ? "record" : "records"} ${action}`,
      );
    });
    const trace = subscribeAgentTrace((event) => {
      if (event.phase === "discover") return;
      const source = modules.find((item) => item.id === event.module);
      if (!source) return;
      if (event.phase === "connector_event") {
        if (!event.listener) return;
        const delivery = traceSteps(event, "")[1];
        const edge = routes.find((route) => route.id === delivery);
        if (edge?.data)
          add(
            source.id,
            `${source.label} · Delivered to ${edge.data.to.label}`,
          );
      } else {
        const tool = source.capabilities?.find(
          (item) => item.id === event.capability,
        );
        if (tool) add(source.id, `${source.label} · ${tool.label}`);
      }
    });
    return () => {
      storage();
      trace();
    };
  }, [active, routes, modules]);
  const visible = updates.filter((item) =>
    modules.some((module) => module.id === item.module),
  );
  const latest = visible[0];
  const pending = accounts.filter(
    (account) =>
      ["failed", "paused", "running"].includes(account.sync_state) &&
      modules.some((module) => module.id === account.provider),
  );
  const syncing = pending.filter(
    (account) => account.sync_state === "running",
  ).length;
  const failed = pending.filter(
    (account) => account.sync_state === "failed",
  ).length;
  const status = failed
    ? `${failed} failed`
    : syncing
      ? `${syncing} syncing`
      : connected
        ? "Live"
        : "Offline";
  return (
    <Popover open={active && open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="connection-stream"
          aria-label={`Connection activity, ${status}`}
        >
          <span
            className="connection-stream-state"
            data-state={failed ? "failed" : connected ? "live" : "offline"}
          >
            <i />
            {status}
          </span>
          <span className="connection-stream-copy truncate" key={latest?.id}>
            {latest?.label ?? "Activity"}
          </span>
          <ChevronUp aria-hidden className="size-3.5 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        sideOffset={10}
        className="w-[min(360px,90vw)] p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="vox-section-title">Connection activity</h2>
          <span className="text-xs text-muted-foreground">
            {connected ? "Live updates" : "Offline"}
          </span>
        </div>
        <div className="max-h-72 overflow-auto">
          {pending.map((account) => (
            <button
              type="button"
              key={account.instance_id}
              onClick={() => {
                setOpen(false);
                onSelect(account.provider);
              }}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-muted"
            >
              <span className="truncate">
                {
                  modules.find((module) => module.id === account.provider)
                    ?.label
                }{" "}
                · {account.display_name || account.account_id}
              </span>
              <AccountStatus account={account} />
            </button>
          ))}
          {visible.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => {
                setOpen(false);
                onSelect(item.module);
              }}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-muted"
            >
              <span>{item.label}</span>
              <time
                className="shrink-0 text-xs tabular-nums text-muted-foreground"
                dateTime={new Date(item.at).toISOString()}
              >
                {new Date(item.at).toLocaleTimeString()}
              </time>
            </button>
          ))}
          {!visible.length && !pending.length && (
            <div className="grid justify-items-center gap-2 px-5 py-6 text-center text-sm text-muted-foreground">
              <Activity className="size-5" />
              {connected
                ? "New activity will appear here as your apps send updates."
                : "Waiting for Vox to reconnect."}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

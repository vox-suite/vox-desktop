import { lazy, Suspense, useId, useState } from "react";
import { Blocks } from "lucide-react";
import { ConnectorActivityPanel } from "./connector-activity-panel";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspaceState, StateRows } from "@/components/ui/workspace-state";
import contextArtwork from "@/assets/context-disconnected.webp";
import { FunctionIcon } from "./setup-node";
import { type useCoreConnectorAccounts } from "./core-connector-accounts";
import { CoreAccountPanel } from "./core-account-panel";
import {
  compatibleExports,
  exportLabel,
  resourceLabel,
  type ModuleDefinition,
} from "./setup-model";

const JsonEditor = lazy(() =>
  import("./json-editor").then(({ JsonEditor }) => ({ default: JsonEditor })),
);
export function ModuleDetails({
  module,
  catalog,
  coreAccounts,
}: {
  module: ModuleDefinition;
  catalog: readonly ModuleDefinition[];
  coreAccounts: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const eventExports = module.exports.filter((port) =>
    module.capabilities?.some(({ event_export }) => event_export === port.id),
  );
  const subscribers = eventExports.length
    ? catalog.filter(
        (target) =>
          target.available &&
          target.id !== module.id &&
          target.inputs.some((input) =>
            eventExports.some((port) => port.schema === input.schema),
          ),
      )
    : [];
  const hasAccounts = module.kind === "connector";
  const [contextOpened, setContextOpened] = useState(false);
  const hasCapabilities = Boolean(
    module.capabilities?.length ||
    module.resources.length ||
    module.slots.length,
  );
  const capabilities = (
    <div className="grid min-w-0 gap-5">
      {Boolean(module.capabilities?.length) && (
        <section className="grid gap-2" aria-label="Module capabilities">
          <h3 className="text-sm font-semibold">Capabilities</h3>
          <ul className="divide-y divide-border">
            {module.capabilities?.map(({ id, label, purpose, icon }) => (
              <li key={id} className="flex items-start gap-2.5 py-2.5">
                <IconTile className="mt-0.5 size-7 shrink-0">
                  <FunctionIcon icon={icon} />
                </IconTile>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{label}</p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">
                    {purpose}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {module.resources.length > 0 && (
        <section className="grid gap-2" aria-label="Owned resources">
          <h3 className="text-sm font-semibold">Owned data</h3>
          <ul className="divide-y divide-border text-xs">
            {module.resources.map((resource) => (
              <li
                key={resource.name}
                className="flex items-baseline justify-between gap-2 py-2"
              >
                <span className="min-w-0 break-words font-medium">
                  {resourceLabel(module, resource)}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {Object.keys(resource.fields).length} fields
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {module.slots.length > 0 && (
        <section className="grid gap-2" aria-label="Extension slots">
          <h3 className="text-sm font-semibold">Extension slots</h3>
          <ul className="grid gap-1 text-xs text-muted-foreground">
            {module.slots.map((slot) => (
              <li key={slot.id}>
                {slot.id} · {slot.capacity}{" "}
                {slot.capacity === 1 ? "place" : "places"}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
  return (
    <Tabs
      defaultValue={hasAccounts ? "accounts" : "capabilities"}
      onValueChange={(tab) => {
        if (tab === "context") setContextOpened(true);
      }}
      className="gap-4"
    >
      <TabsList
        className="setup-inspector-tabs w-full"
        aria-label="Module details"
      >
        {hasAccounts && <TabsTrigger value="accounts">Accounts</TabsTrigger>}
        <TabsTrigger value="capabilities">Capabilities</TabsTrigger>
        {hasAccounts && <TabsTrigger value="activity">Activity</TabsTrigger>}
        <TabsTrigger
          value="context"
          className="data-[state=active]:text-violet"
        >
          Context
        </TabsTrigger>
      </TabsList>
      {hasAccounts && (
        <TabsContent
          value="accounts"
          forceMount
          className="data-[state=inactive]:hidden"
        >
          <CoreAccountPanel module={module} service={coreAccounts} />
        </TabsContent>
      )}
      {hasAccounts && (
        <TabsContent value="activity">
          <ConnectorActivityPanel provider={module.id} />
        </TabsContent>
      )}
      <TabsContent value="capabilities">
        {hasCapabilities ? (
          capabilities
        ) : (
          <WorkspaceState
            artwork={
              <IconTile>
                <Blocks />
              </IconTile>
            }
            title="No capabilities exposed"
          />
        )}
      </TabsContent>
      <TabsContent
        value="context"
        forceMount
        className="grid gap-5 data-[state=inactive]:hidden"
      >
        {!module.contract && !subscribers.length && !module.inputs.length && (
          <WorkspaceState
            className="rounded-lg border border-border bg-surface-raised px-3 py-6"
            artwork={
              <img
                src={contextArtwork}
                alt=""
                width={720}
                height={240}
                className="h-auto w-full max-w-64"
              />
            }
            title="No context configured"
            description="This module has no context settings or connected inputs."
          />
        )}
        {contextOpened && module.contract && (
          <ContractEditor
            key={JSON.stringify(module.contract)}
            module={module}
            service={coreAccounts}
          />
        )}
        {subscribers.map((target) => (
          <ModuleInputs
            key={target.id}
            module={target}
            catalog={catalog}
            service={coreAccounts}
            publisher={module.id}
          />
        ))}
        {module.inputs.length > 0 && (
          <ModuleInputs
            module={module}
            catalog={catalog}
            service={coreAccounts}
          />
        )}
        {coreAccounts.message && !module.inputs.length && (
          <p role="status" className="text-xs text-muted-foreground">
            {coreAccounts.message}
          </p>
        )}
      </TabsContent>
    </Tabs>
  );
}

function ContractEditor({
  module,
  service,
}: {
  module: ModuleDefinition;
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const original = JSON.stringify(module.contract, null, 2);
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const errorId = useId();
  return (
    <form
      className="grid gap-2 text-xs"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        try {
          const contract = JSON.parse(draft);
          if (
            !contract ||
            !Array.isArray(contract.orchestrator) ||
            typeof contract.sync_to_database !== "boolean"
          ) {
            setError(
              "Enter an orchestrator function list and a database sync setting.",
            );
            return;
          }
          void service.saveModuleContract(module.id, contract);
        } catch {
          setError("Enter valid JSON.");
        }
      }}
    >
      <h3 className="text-sm font-semibold">Module contract</h3>
      <Suspense
        fallback={
          <StateRows
            label="Loading JSON editor…"
            count={3}
            className="rounded-md border border-border"
          />
        }
      >
        <JsonEditor
          label="Module contract JSON"
          initialValue={original}
          invalid={Boolean(error)}
          describedBy={errorId}
          onChange={(value) => {
            setDraft(value);
            setError("");
          }}
        />
      </Suspense>
      <p
        id={errorId}
        role={error ? "alert" : undefined}
        className={error ? "text-destructive" : "sr-only"}
      >
        {error || "Edit the JSON contract and save to apply your changes."}
      </p>
      <Button
        type="submit"
        size="sm"
        variant={draft === original ? "outline" : "default"}
        className="justify-self-end"
        disabled={draft === original || service.busy}
      >
        Save contract
      </Button>
    </form>
  );
}

export function ModuleInputs({
  module,
  catalog,
  service,
  publisher,
}: {
  publisher?: string;
  module: ModuleDefinition;
  catalog: readonly ModuleDefinition[];
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [selection, setSelection] = useState("");
  const sourceField = useId();
  const links = service.moduleLinks;
  const active =
    links?.filter(
      ({ target_module, source }) =>
        target_module === module.id &&
        (!publisher || source.module === publisher),
    ) ?? [];
  const choices = compatibleExports(
    module,
    publisher
      ? catalog
          .filter(({ id }) => id === publisher)
          .map((source) => ({
            ...source,
            exports: source.exports.filter(({ id }) =>
              source.capabilities?.some(
                ({ event_export }) => event_export === id,
              ),
            ),
          }))
      : catalog,
    service.data?.accounts ?? [],
    active,
  );
  const selected = choices.get(selection);

  return (
    <section className="grid gap-2" aria-label="Declared inputs">
      <h3 className="text-sm font-semibold">
        {publisher ? `${module.label} subscription` : "Inputs"}
      </h3>
      <ul className="grid gap-2 text-xs text-muted-foreground">
        {module.inputs.map((input) => (
          <li key={input.id} className="grid gap-1">
            <span>{input.purpose}</span>
            <code className="break-all font-mono">{input.schema}</code>
          </li>
        ))}
      </ul>
      {links === null ? (
        <WorkspaceState
          error
          title="Module links unavailable"
          className="rounded-md border border-border py-5"
          onRetry={() => void service.reload()}
        />
      ) : !links ? (
        <StateRows label="Loading module links…" count={2} />
      ) : !active.length && !choices.size ? (
        <WorkspaceState
          title="No compatible sources"
          description="Linked modules with a compatible export appear here."
          className="rounded-md border border-border py-5"
        />
      ) : null}
      {active.length > 0 && (
        <ul aria-label="Enabled sources" className="grid gap-2 text-xs">
          {active.map((link) => {
            const source = catalog.find(({ id }) => id === link.source.module);
            const account = service.data?.accounts.find(
              ({ instance_id }) => instance_id === link.source.instance_id,
            );
            return (
              <li
                key={link.id}
                className="flex items-center justify-between gap-2 rounded-md border p-2"
              >
                <span className="min-w-0 break-words">
                  {source?.label ?? link.source.module} ·{" "}
                  {account?.display_name ||
                    account?.account_id ||
                    (source
                      ? exportLabel(source, link.source.export)
                      : link.source.export)}
                  <span className="block text-muted-foreground">
                    Subscribed · {link.input}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={service.busy}
                  onClick={() => void service.disconnectModule(link.id)}
                >
                  Disconnect
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {links && module.available && choices.size > 0 && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (selected)
              void service.connectModule(selected.request).then((ok) => {
                if (ok) setSelection("");
              });
          }}
        >
          <div className="grid gap-1.5">
            <label htmlFor={sourceField} className="text-xs font-medium">
              Source export
            </label>
            <Select
              value={selected ? selection : ""}
              onValueChange={setSelection}
              required
            >
              <SelectTrigger id={sourceField} className="w-full min-w-0">
                <SelectValue placeholder="Choose a linked source" />
              </SelectTrigger>
              <SelectContent position="popper">
                {Array.from(choices, ([key, choice]) => (
                  <SelectItem key={key} value={key}>
                    {choice.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" size="sm" disabled={!selected || service.busy}>
            Connect
          </Button>
        </form>
      )}
      {service.message && !publisher && (
        <p role="status" className="text-xs">
          {service.message}
        </p>
      )}
    </section>
  );
}

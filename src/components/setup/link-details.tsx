import { ArrowDown, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModuleIcon } from "./setup-node";
import type { CoreAccount } from "./core-connector-accounts";
import { operationLabel, type SetupEdge } from "./setup-model";

export function LinkDetails({
  edge,
  accounts,
  onSelect,
}: {
  edge: SetupEdge;
  accounts: CoreAccount[];
  onSelect: (id: string) => void;
}) {
  if (!edge.data) return null;
  const { kind, from, to, rules } = edge.data;
  const syncAccounts = accounts.filter(({ instance_id }) =>
    rules.some((rule) => rule.instance_id === instance_id),
  );
  return (
    <div className="grid gap-4">
      <dl className="setup-link-route" data-wire={kind}>
        {(
          [
            [kind === "source_read" ? "Reader" : "Source", from],
            [kind === "source_read" ? "Data source" : "Destination", to],
          ] as const
        ).map(([label, endpoint]) => (
          <div key={label}>
            {(label === "Destination" || label === "Data source") && (
              <ArrowDown aria-hidden className="setup-link-arrow" />
            )}
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>
              <Button
                variant="ghost"
                className="h-auto w-full justify-start"
                onClick={() => onSelect(endpoint.id)}
              >
                <ModuleIcon module={endpoint} />
                {endpoint.label}
                <ArrowRight aria-hidden className="ml-auto" />
              </Button>
            </dd>
          </div>
        ))}
      </dl>
      <ul className="grid gap-2" aria-label="Effective permissions">
        {rules.map((rule) => {
          const account = syncAccounts.find(
            ({ instance_id }) => instance_id === rule.instance_id,
          );
          return (
            <li
              key={rule.id}
              className="grid gap-2 rounded-md border p-2.5 text-xs"
            >
              <ul
                className="setup-operation-labels"
                aria-label="Allowed operations"
              >
                {rule.operations.map((operation) => (
                  <li key={operation} data-wire={operation}>
                    {operationLabel(operation)}
                  </li>
                ))}
              </ul>
              <dl className="grid gap-1">
                <div>
                  <dt className="text-muted-foreground">Purpose</dt>
                  <dd>{rule.purpose}</dd>
                </div>
                {rule.resource && (
                  <div>
                    <dt className="text-muted-foreground">Resource</dt>
                    <dd className="break-all font-mono">{rule.resource}</dd>
                  </div>
                )}
                {rule.instance_id && (
                  <div>
                    <dt className="text-muted-foreground">Account</dt>
                    <dd className="break-all">
                      {account?.display_name ||
                        account?.account_id ||
                        rule.instance_id}
                    </dd>
                  </div>
                )}
              </dl>
            </li>
          );
        })}
      </ul>
      {syncAccounts.length > 0 && (
        <ul className="grid gap-2" aria-label="Storage activity">
          {syncAccounts.map((account) => (
            <li
              key={account.instance_id}
              className="grid gap-1 rounded-md border p-2.5 text-xs"
            >
              <span className="font-medium">
                {account.display_name || account.account_id}
              </span>
              <span role="status" className="text-muted-foreground">
                {account.sync_state === "running" && "Sync in progress"}
                {account.sync_state === "failed" && "Sync failed"}
                {account.sync_state === "never" && "Waiting for first sync"}
                {account.sync_state === "succeeded" &&
                  `${account.sync_counts?.changed ?? 0} records changed on last sync`}
              </span>
              {account.last_record_change_at && (
                <span className="text-muted-foreground">
                  Last record change{" "}
                  <time dateTime={account.last_record_change_at}>
                    {new Date(account.last_record_change_at).toLocaleString()}
                  </time>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

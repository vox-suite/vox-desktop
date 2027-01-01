import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { SearchField } from "@/components/ui/search-field";
import { WorkspaceState } from "@/components/ui/workspace-state";
import type { CoreAccount } from "./core-connector-accounts";
import type { SetupNode } from "./setup-model";
import { NodeStatus, AccountStatus } from "./connection-status";
import { ModuleIcon } from "./setup-node";

export function ConnectionList({
  nodes,
  accounts,
  onSelect,
}: {
  nodes: SetupNode[];
  accounts: CoreAccount[];
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const term = query.toLocaleLowerCase().trim();
  const rows = nodes
    .flatMap(({ data, selected }) => {
      const matches = accounts.filter(
        (account) => account.provider === data.module.id,
      );
      return (matches.length ? matches : [null]).map((account) => ({
        data,
        selected,
        account,
      }));
    })
    .filter(({ account, data }) =>
      [
        data.module.label,
        data.module.description,
        account?.display_name,
        account?.account_id,
      ].some((value) => value?.toLocaleLowerCase().includes(term)),
    );
  return (
    <div className="connection-directory">
      <SearchField
        className="w-full max-w-md"
        label="Search connections"
        placeholder="Search connections and accounts"
        shortcut
        value={query}
        onValueChange={setQuery}
      />
      {(["connector", "module", "core"] as const).map((kind) => {
        const group = rows.filter(({ data }) => data.module.kind === kind);
        if (!group.length) return null;
        return (
          <section key={kind}>
            <h2 className="vox-section-title">
              {
                {
                  connector: "Apps",
                  module: "Workspace",
                  core: "Vox services",
                }[kind]
              }
            </h2>
            {group.map(({ data, selected, account }) => {
              const { module, status } = data;
              const synced = account?.last_synced_at;
              const name = account?.display_name || account?.account_id;
              return (
                <button
                  type="button"
                  key={account?.instance_id ?? module.id}
                  className="connection-directory-row"
                  aria-current={selected || undefined}
                  onClick={() => onSelect(module.id)}
                >
                  <ModuleIcon module={module} />
                  <span className="grid min-w-0 gap-0.5">
                    <strong className="truncate font-medium">
                      {module.label}
                    </strong>
                    <span
                      className={
                        name
                          ? "truncate text-xs text-action"
                          : "truncate text-xs text-muted-foreground"
                      }
                      title={name || module.description}
                    >
                      {name || module.description}
                    </span>
                  </span>
                  <span className="grid justify-items-end gap-0.5">
                    {account ? (
                      <AccountStatus account={account} />
                    ) : (
                      status && <NodeStatus status={status} />
                    )}
                    {synced && (
                      <time
                        dateTime={synced}
                        title="Last successful sync"
                        className="text-xs tabular-nums text-muted-foreground"
                      >
                        {new Date(synced).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </time>
                    )}
                  </span>
                  <ChevronRight
                    className="size-4 text-muted-foreground"
                    aria-hidden
                  />
                </button>
              );
            })}
          </section>
        );
      })}
      {!rows.length && (
        <WorkspaceState
          title="No matching connections"
          description="Try another app or account name."
        />
      )}
    </div>
  );
}

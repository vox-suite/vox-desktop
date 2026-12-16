import type { CoreAccount } from "./core-connector-accounts";
import type { SetupNode } from "./setup-model";

const statusText = {
  linked: "Linked",
  paused: "Paused",
  unlinked: "Account needed",
  syncing: "Syncing",
  failed: "Sync failed",
  unavailable: "Setup unavailable",
} satisfies Record<NonNullable<SetupNode["data"]["status"]>, string>;

export function NodeStatus({
  status,
  label,
}: {
  status: keyof typeof statusText;
  label?: string;
}) {
  return (
    <span className="connection-status" data-status={status}>
      <i aria-hidden />
      {label ?? statusText[status]}
    </span>
  );
}

const accountStates = {
  running: "syncing",
  failed: "failed",
  paused: "paused",
  never: "linked",
  succeeded: "linked",
} as const;

export function AccountStatus({ account }: { account: CoreAccount }) {
  const state = account.sync_state;
  const label =
    state === "never"
      ? "Never synced"
      : state === "succeeded"
        ? account.account_id === "import"
          ? "Imported"
          : "Synced"
        : undefined;
  return <NodeStatus status={accountStates[state]} label={label} />;
}

export type Kind =
  "microphone" | "audio" | "location" | "notifications" | "slack";
export type Authorization =
  | "allowed"
  | "pending"
  | "denied"
  | "restricted"
  | "unknown"
  | "quiet"
  | "scoped";
export type Snapshot = Record<Exclude<Kind, "audio">, Authorization>;
export interface PermissionPort {
  status(): Promise<Snapshot>;
  action(kind: Kind, request: boolean): Promise<void>;
}

export function permissionStep(kind: Kind, snapshot?: Snapshot) {
  const state = kind === "audio" ? "manual" : (snapshot?.[kind] ?? "unknown");
  const request = state === "pending" && kind !== "slack";
  const label =
    {
      manual: "Check manually",
      scoped: "Check Slack access manually",
      unknown: "Status unknown",
      allowed: "Allowed",
      pending: "Not requested",
      denied: "Not allowed",
      restricted: "Restricted by macOS",
      quiet: "Alerts off or delivered quietly",
    }[state] ?? "Status unknown";
  return { state, request, label };
}

// A slow system query must not overwrite a newer result after returning.
export function observePermissions(
  port: PermissionPort,
  publish: (value: Snapshot | null) => void,
) {
  let revision = 0;
  let disposed = false;
  async function refresh() {
    if (disposed) return;
    const current = ++revision;
    const result = await port.status().catch(() => null);
    if (!disposed && current === revision) publish(result);
  }
  return {
    refresh,
    dispose() {
      disposed = true;
    },
  };
}

// The timer belongs to the click, independent of focus and status refreshes.
// Stopping this watch never answers or dismisses a native consent dialog.
export function requestPermission(
  port: PermissionPort,
  kind: Kind,
  onFailure: (message: string) => void,
  onDispatched: () => void,
) {
  let active = true;
  const timer = setTimeout(
    () =>
      fail(
        "Vox stopped waiting after one minute. Check System Settings and refresh to see the latest decision.",
      ),
    60_000,
  );
  function stop() {
    active = false;
    clearTimeout(timer);
  }
  function fail(message: string) {
    if (!active) return;
    stop();
    onFailure(message);
  }
  void port.action(kind, true).then(
    () => {
      if (active) onDispatched();
    },
    () => {
      fail(
        kind === "notifications"
          ? "Vox couldn’t request notification access. Open the installed Vox app or check System Settings → Notifications → Vox."
          : "Vox couldn’t request access. Check the System Settings path below and refresh.",
      );
    },
  );
  return stop;
}

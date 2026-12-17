import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { platform } from "@/platform";

type Status = {
  connected: boolean;
  running?: boolean;
  last_success?: string | null;
  failed?: boolean;
};
const request = <T,>(method: "GET" | "POST" | "DELETE", action: string) =>
  platform().http.request<T>({
    method,
    path: "/v1/connector-accounts/fold/" + action,
    timeoutMs: action === "refresh" ? 190000 : 30000,
  });

export function FoldConnection({ available }: { available: boolean }) {
  const [status, setStatus] = useState<Status>();
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!available || busy) return;
    let stopped = false;
    let timer: number | undefined;
    async function poll() {
      try {
        const next = await request<Status>("GET", "status");
        if (stopped) return;
        setStatus(next);
        if (next.connected) setWaiting(false);
        if (
          (waiting && !next.connected) ||
          next.running ||
          (next.connected && !next.last_success && !next.failed)
        )
          timer = window.setTimeout(poll, 4000);
      } catch {
        if (!stopped)
          setMessage(
            "Couldn’t load Fold. Check your connection and try again.",
          );
      }
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [available, busy, waiting, retry]);
  async function run(action: "start" | "refresh" | "disconnect") {
    setBusy(true);
    setMessage("");
    try {
      if (action === "start") {
        const browser = platform().browser;
        if (!browser) throw Error();
        const { url } = await request<{ url: string }>("POST", "start");
        const dest = new URL(url);
        if (
          dest.origin !== "https://mcp.fold.money" ||
          dest.pathname !== "/oauth/authorize" ||
          dest.username ||
          dest.password
        )
          throw Error();
        await browser.openExternal(dest.href);
        setWaiting(true);
      } else if (action === "refresh") {
        const { changed } = await request<{ changed: number }>(
          "POST",
          "refresh",
        );
        setMessage(
          changed === 1
            ? "1 transaction updated."
            : changed + " transactions updated.",
        );
      } else {
        await request("DELETE", "status");
        setWaiting(false);
        setStatus({ connected: false });
        setMessage(
          "Sync stopped. Existing Finance records remain. You can revoke Vox in Fold.",
        );
      }
    } catch {
      setMessage(
        "Fold couldn’t complete this request. Check MCP access in Fold and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!available)
    return (
      <p className="text-sm text-muted-foreground">
        Fold sign-in needs a callback URL configured on Vox Core.
      </p>
    );
  return (
    <section className="grid gap-3 text-sm" aria-label="Fold connection">
      <h3 className="vox-section-title">Fold Money</h3>
      <p>
        Vox reads INR transactions from Fold every six hours and saves them in
        Finance. Gmail is optional.
      </p>
      {status?.connected ? (
        <>
          <p role="status">
            {status.running
              ? "Syncing transactions…"
              : status.failed
                ? "Sync failed. Check Fold access and retry."
                : status.last_success
                  ? "Last synced " +
                    new Date(status.last_success).toLocaleString()
                  : "Waiting for the first sync…"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || status.running}
              onClick={() => void run("refresh")}
            >
              Sync now
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => void run("disconnect")}
            >
              Disconnect
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Disconnecting stops future imports and keeps saved transactions.
          </p>
        </>
      ) : waiting ? (
        <>
          <p role="status">Finish signing in to Fold in your browser.</p>
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => void run("disconnect")}
          >
            Cancel sign-in
          </Button>
        </>
      ) : status ? (
        <>
          <p className="text-muted-foreground">
            Link a bank in Fold, then enable MCP in your Fold profile. A paid
            Fold plan may be required.
          </p>
          <Button disabled={busy} onClick={() => void run("start")}>
            Connect Fold
          </Button>
        </>
      ) : !message ? (
        <p role="status">Checking Fold…</p>
      ) : null}
      {message && <p role="status">{message}</p>}
      {message && !status && (
        <Button
          variant="outline"
          onClick={() => {
            setMessage("");
            setRetry((n) => n + 1);
          }}
        >
          Retry
        </Button>
      )}
    </section>
  );
}

import { useEffect, useState } from "react";
import { platform } from "@/platform";
import { useDesktopContext } from "@/hooks/use-desktop-control";
import { parseSurface, type Surface } from "./surface";

const hour = 3_600_000;
type Snapshot = {
  account: string;
  timezone: string;
  refresh: number;
  surface: Surface | null;
};
export function useHome(
  account: string,
  enabled: boolean,
  foreground: boolean,
) {
  const { timezone } = useDesktopContext();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const current =
    enabled && snapshot?.account === account && snapshot.timezone === timezone
      ? snapshot
      : undefined;
  useEffect(() => {
    if (!enabled || !foreground) return;
    let stopped = false;
    const timer = window.setTimeout(
      async () => {
        let surface: Surface | null = null;
        try {
          surface = parseSurface(
            await platform().http.request<unknown>({
              method: "POST",
              path: "/v1/connector-accounts/home",
              body: { timezone },
              timeoutMs: 12000,
            }),
          );
        } catch {
          // Older Core versions and transient failures keep navigation available.
        }
        if (!stopped)
          setSnapshot({
            account,
            timezone,
            surface,
            refresh: Date.now() + (surface ? 3 * hour : 5 * 60000),
          });
      },
      Math.max(0, (current?.refresh ?? 0) - Date.now()),
    );
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [account, enabled, foreground, timezone, current]);
  return current?.surface;
}

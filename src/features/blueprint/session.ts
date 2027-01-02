import { createContext, useContext, useSyncExternalStore } from "react";
import type { Blueprint } from "./document";
import { platform } from "@/platform";

export const BlueprintContext = createContext<{
  document: Blueprint;
  expand: () => void;
  sessions?: {
    items: Blueprint[];
    device?: import("./recovery").DeviceIO;
    persistent: boolean;
    open: (sheet: Blueprint) => void;
    activate: (doc: Blueprint) => void;
    create: () => void;
    close: () => void;
    remove: (id: string) => void;
    queue: { current: Promise<void> };
    call: { activeCall: boolean };
  };
} | null>(null);
export function useDrawing() {
  const session = useContext(BlueprintContext);
  if (!session) throw Error("Blueprint requires a workspace");
  const { document } = session;
  return {
    ...session,
    ...useSyncExternalStore(document.subscribe, document.snapshot),
  };
}
export function requestPlan(
  message: string,
  blueprint: ReturnType<Blueprint["context"]> & { review?: string },
) {
  return platform().http.request<{
    reply: string;
    blueprint?: unknown;
    review?: unknown;
  }>({
    method: "POST",
    path: "/v1/connector-accounts/agent/blueprint",
    body: { message, blueprint },
    timeoutMs: 45000,
  });
}

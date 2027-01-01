import { createContext, useContext, useSyncExternalStore } from "react";
import type { Blueprint } from "./document";
import { platform } from "@/platform";

export const BlueprintContext = createContext<{
  document: Blueprint;
  expand: () => void;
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
  blueprint: ReturnType<Blueprint["context"]>,
) {
  return platform().http.request<{ reply: string; blueprint?: unknown }>({
    method: "POST",
    path: "/v1/connector-accounts/agent/blueprint",
    body: { message, blueprint },
    timeoutMs: 45000,
  });
}

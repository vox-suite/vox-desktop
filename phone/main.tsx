import { createRoot } from "react-dom/client";
import { installPlatform, type HttpRequest, type Platform } from "@/platform";
import BlueprintPage from "@/components/blueprint/blueprint-page";
import { BlueprintWorkspace } from "@/components/blueprint/workspace";
import "@/index.css";
import "./phone.css";

// The native host keeps authentication and only accepts Blueprint operations.
declare global {
  interface Window {
    BlueprintHost: { send: (id: string, request: string) => void };
    blueprintResult: (id: string, status: number, body: string) => void;
    blueprintBack: () => boolean;
  }
}
const pending = new Map<string, (status: number, body: string) => void>();
window.blueprintResult = (id, status, body) => pending.get(id)?.(status, body);
function request<T>(input: HttpRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(
      () => window.blueprintResult(id, 408, ""),
      (input.timeoutMs ?? 20000) + 3000,
    );
    pending.set(id, (status, body) => {
      clearTimeout(timer);
      pending.delete(id);
      if (status !== 200) {
        reject(Error("Request failed (" + status + ")"));
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Error("Invalid response"));
      }
    });
    try {
      window.BlueprintHost.send(id, JSON.stringify(input));
    } catch {
      window.blueprintResult(id, 503, "");
    }
  });
}
window.blueprintBack = () => {
  const target =
    document.querySelector<HTMLButtonElement>(
      '[role="dialog"] [data-slot="dialog-close"]',
    ) ??
    document.querySelector<HTMLButtonElement>('[aria-label="Close chat"]') ??
    document.querySelector<HTMLButtonElement>('[aria-label="All blueprints"]');
  if (target) {
    target.click();
    return true;
  }
  return pending.size > 0;
};
document.documentElement.dataset.theme =
  location.hash === "#light" ? "light" : "dark";
installPlatform({ http: { request } } as Platform);
createRoot(document.getElementById("root")!).render(
  <BlueprintWorkspace expand={() => {}} activeCall={false} persistent>
    <BlueprintPage activeCall={false} />
  </BlueprintWorkspace>,
);

import {
  workspaceCommand,
  type WorkspaceCommand,
} from "@/features/blueprint/open-by-voice";
import type { VoiceTransport } from "@/components/blueprint/voice";
import { createRoot } from "react-dom/client";
import { installPlatform, type HttpRequest, type Platform } from "@/platform";
import BlueprintPage from "@/components/blueprint/blueprint-page";
import { BlueprintWorkspace } from "@/components/blueprint/workspace";
import "@/index.css";
import "./phone.css";

// The native host keeps authentication and only accepts Blueprint operations.
declare global {
  interface Window {
    voxCall: (active: boolean, command?: string) => void;
    voxPacket: (packet: string) => void;
    BlueprintHost: {
      voice: (message: string) => boolean;
      send: (id: string, request: string) => void;
    };
    blueprintResult: (id: string, status: number, body: string) => void;
    blueprintBack: () => boolean;
  }
}
const pending = new Map<string, (status: number, body: string) => void>();
window.blueprintResult = (id, status, body) => pending.get(id)?.(status, body);
function httpRequest<T>(input: HttpRequest): Promise<T> {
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
installPlatform({ http: { request: httpRequest } } as Platform);
let receiver: Parameters<VoiceTransport["listen"]>[0] | undefined;
function transmit(data: unknown) {
  if (!window.BlueprintHost.voice(JSON.stringify(data)))
    throw Error("Vox voice is unavailable. Reconnect to continue.");
}
const voice: VoiceTransport = {
  async listen(fn) {
    receiver = fn;
    return () => {
      if (receiver === fn) receiver = undefined;
    };
  },
  async say(text) {
    transmit({ type: "text", text });
  },
  async send(context) {
    transmit({ type: "blueprint_context", context });
  },
  async decline(handoff) {
    transmit({
      type: "blueprint_context",
      context: { handoff, declined: true },
    });
  },
};
const root = createRoot(document.getElementById("root")!);
let request: WorkspaceCommand | undefined;
window.voxPacket = (packet) => receiver?.(JSON.parse(packet));
window.voxCall = (active, raw) => {
  const cmd = raw
    ? workspaceCommand.safeParse(JSON.parse(raw)).data
    : undefined;
  if (!active) request = undefined;
  else if (cmd?.page === "blueprint" && cmd.id !== request?.id) request = cmd;
  root.render(
    <BlueprintWorkspace expand={() => {}} activeCall={active} persistent>
      <BlueprintPage
        activeCall={active}
        request={request}
        voiceTransport={voice}
      />
    </BlueprintWorkspace>,
  );
};
window.voxCall(false);

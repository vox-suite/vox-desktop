import type { DeviceIO } from "@/features/blueprint/recovery";
import { createRoot } from "react-dom/client";
import { BlueprintWorkspace } from "@/components/blueprint/workspace";
import BlueprintPage from "@/components/blueprint/blueprint-page";
import type { VoiceTransport } from "@/components/blueprint/voice";
import "@/index.css";

let receive: Parameters<VoiceTransport["listen"]>[0] | undefined;
const contexts: unknown[] = [];
const messages: string[] = [];
const transport: VoiceTransport = {
  async listen(fn) {
    receive = fn;
    return () => {
      if (receive === fn) receive = undefined;
    };
  },
  async send(context) {
    contexts.push(context);
  },
  async say(text) {
    messages.push(text);
  },
};
Object.assign(window, {
  contexts,
  messages,
  deliver: (packet: Parameters<NonNullable<typeof receive>>[0]) =>
    receive?.(packet),
});
createRoot(document.getElementById("fixture")!).render(
  <BlueprintWorkspace
    activeCall
    expand={() => {}}
    storage={(window as Window & { testRecovery?: DeviceIO }).testRecovery}
  >
    <BlueprintPage activeCall voiceTransport={transport} />
  </BlueprintWorkspace>,
);

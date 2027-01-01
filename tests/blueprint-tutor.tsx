import { createRoot } from "react-dom/client";
import { BlueprintContext } from "@/features/blueprint/session";
import { Blueprint } from "@/features/blueprint/document";
import BlueprintPage from "@/components/blueprint/blueprint-page";
import type { VoiceTransport } from "@/components/blueprint/voice";
import "@/index.css";

const drawing = new Blueprint();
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
  <BlueprintContext.Provider value={{ document: drawing, expand: () => {} }}>
    <BlueprintPage activeCall voiceTransport={transport} />
  </BlueprintContext.Provider>,
);

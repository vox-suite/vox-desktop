import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  ArrowUp,
  MessageCircle,
  MicOff,
  SlidersHorizontal,
} from "lucide-react";
import { desktopActions } from "@/features/desktop-control/action-state";
import { VoxStatusLogo } from "@/components/vox-status-logo";
import { EndVoiceButton, VoiceIcon } from "./voice-icons";
import { ConversationTape } from "@/components/conversation-tape";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/elevenlabs/conversation";
import { Message, MessageContent } from "@/components/elevenlabs/message";
import { CanvasPanel, CanvasWorkbench } from "@/components/ui/canvas-panel";
import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar";

export type SidebarVoiceProps = {
  isActive: boolean;
  speaking: boolean;
  micLevel: number;
  callState: string;
  error: string;
  onToggleCall: () => void;
  chatOpen: boolean;
  toggleChat: () => void;
};

type ChatMessage = { id: number; text: string; state: "sent" | "failed" };
const iconButton =
  "flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-ink/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40";

export function SidebarVoiceControls({
  isActive,
  speaking,
  micLevel,
  callState,
  error,
  onToggleCall,
  chatOpen,
  toggleChat,
}: SidebarVoiceProps) {
  const actions = useSyncExternalStore(
    desktopActions.subscribe,
    desktopActions.snapshot,
  );
  const pending = Object.values(actions).find(
    (action) => action.phase === "started",
  );
  const [microphones, setMicrophones] = useState<string[]>([]);
  const [selectedMicrophone, setSelectedMicrophone] = useState<string | null>(
    null,
  );
  const [loadingMicrophones, setLoadingMicrophones] = useState(false);
  const [switchingMicrophone, setSwitchingMicrophone] = useState(false);
  const [muted, setMuted] = useState(false);
  const [wasActive, setWasActive] = useState(isActive);
  const [messageError, setMessageError] = useState("");
  const [changingMute, setChangingMute] = useState(false);
  if (wasActive !== isActive) {
    setWasActive(isActive);
    if (!isActive) setMuted(false);
  }
  const connecting = callState === "connecting";
  const failure = messageError || error;
  const title = connecting
    ? "Connecting…"
    : isActive
      ? speaking
        ? "Vox is speaking"
        : muted
          ? "Microphone muted"
          : "Listening"
      : "Talk to Vox";
  const micAction = isActive
    ? muted ? "Unmute microphone" : "Mute microphone"
    : title;
  async function toggleMicrophone() {
    if (!isActive) {
      setMessageError("");
      onToggleCall();
      return;
    }
    setChangingMute(true);
    try {
      await invoke("set_call_muted", { muted: !muted });
      setMuted(!muted);
      setMessageError("");
    } catch (cause) {
      setMessageError(String(cause));
    } finally {
      setChangingMute(false);
    }
  }
  const detail =
    failure ||
    (pending
      ? `Vox is ${pending.action.replaceAll("_", " ")}…`
      : isActive
        ? "Live session"
        : "Your voice, anywhere in Vox");
  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <div className="vox-glass-control relative overflow-hidden group-data-[collapsible=icon]:overflow-visible rounded-xl border border-border bg-surface-raised p-2 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:p-0">
            <div className="flex items-center gap-2 group-data-[collapsible=icon]:flex-col">
              <button
                type="button"
                aria-label={micAction}
                title={micAction}
                disabled={connecting || changingMute}
                onClick={toggleMicrophone}
                className={`flex min-w-0 items-center gap-2 rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 ${isActive ? "shrink-0" : "flex-1 group-data-[collapsible=icon]:flex-none"}`}
              >
                <span aria-hidden className="voice-mic" data-muted={muted}>
                  {muted ? <MicOff size={19} /> : <VoiceIcon kind="mic" />}
                </span>
                {!isActive && (
                  <span className="truncate text-xs font-medium group-data-[collapsible=icon]:sr-only">
                    {title}
                  </span>
                )}
              </button>
              <span
                role="status"
                className={isActive
                  ? "min-w-0 flex-1 truncate text-xs font-medium group-data-[collapsible=icon]:sr-only"
                  : "sr-only"}
              >
                {title}
                <span className="sr-only">. {detail}</span>
              </span>
              <button
                type="button"
                id="vox-chat-trigger"
                aria-label={chatOpen ? "Close Vox chat" : "Open Vox chat"}
                title={chatOpen ? "Close Vox chat" : "Open Vox chat"}
                aria-expanded={chatOpen}
                aria-controls={chatOpen ? "vox-chat" : undefined}
                onClick={toggleChat}
                className="voice-chat"
              >
                <VoiceIcon kind="chat" />
              </button>
            </div>
            {(isActive || connecting) && (
              <div className="mt-2 flex items-center gap-2 group-data-[collapsible=icon]:flex-col">
                <DropdownMenu
                  onOpenChange={async (isOpen) => {
                    if (!isOpen) return;
                    setLoadingMicrophones(true);
                    try {
                      setMicrophones(
                        await invoke<string[]>("list_microphones"),
                      );
                      setMessageError("");
                    } catch (cause) {
                      setMessageError(String(cause));
                    } finally {
                      setLoadingMicrophones(false);
                    }
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Microphone settings"
                      title="Choose microphone"
                      className={iconButton}
                    >
                      <SlidersHorizontal size={15} aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="top"
                    align="start"
                    className="w-64"
                  >
                    <DropdownMenuLabel>Microphone input</DropdownMenuLabel>
                    {[null, ...new Set(microphones)].map((name) => (
                      <DropdownMenuItem
                        key={name ?? "default"}
                        disabled={switchingMicrophone || loadingMicrophones}
                        onSelect={async () => {
                          setSwitchingMicrophone(true);
                          try {
                            await invoke("select_microphone", { name });
                            setSelectedMicrophone(name);
                            setMessageError("");
                          } catch (cause) {
                            setMessageError(String(cause));
                          } finally {
                            setSwitchingMicrophone(false);
                          }
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {name ?? "System Default"}
                        </span>
                        {selectedMicrophone === name && (
                          <Check className="size-4" />
                        )}
                      </DropdownMenuItem>
                    ))}
                    {loadingMicrophones && (
                      <DropdownMenuItem disabled>
                        Finding microphones…
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                  <ConversationTape
                    active={isActive && !muted}
                    micLevel={muted ? 0 : micLevel}
                    voxSpeaking={speaking}
                  />
                </div>
                <EndVoiceButton
                  label={connecting ? "Cancel connection" : "End session"}
                  onClick={onToggleCall}
                />
              </div>
            )}
            {failure && (
              <p
                role="alert"
                className={chatOpen && !messageError
                  ? "mt-2 text-[11px] text-danger group-data-[collapsible=icon]:sr-only"
                  : "mt-2 text-[11px] text-danger group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:bottom-0 group-data-[collapsible=icon]:left-full group-data-[collapsible=icon]:z-50 group-data-[collapsible=icon]:ml-3 group-data-[collapsible=icon]:w-max group-data-[collapsible=icon]:max-w-60 group-data-[collapsible=icon]:rounded-lg group-data-[collapsible=icon]:border group-data-[collapsible=icon]:border-border group-data-[collapsible=icon]:bg-surface-raised group-data-[collapsible=icon]:p-2 group-data-[collapsible=icon]:shadow-lg"}
              >
                {failure}
              </p>
            )}
          </div>
        </SidebarMenuItem>
      </SidebarMenu>
    </>
  );
}

export function ChatWorkbench({
  children,
  blueprintHost,
  chatOpen,
  toggleChat,
  error,
  isActive,
  callState,
}: Pick<
  SidebarVoiceProps,
  "chatOpen" | "toggleChat" | "error" | "isActive" | "callState"
> & {
  children: ReactNode;
  blueprintHost?: (host: HTMLDivElement | null) => void;
}) {
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageError, setMessageError] = useState("");
  const [sending, setSending] = useState(false);
  const failure = messageError || error;
  const connecting = callState === "connecting";
  const chatLogoState = failure
    ? "error"
    : connecting
      ? "connecting"
      : isActive
        ? "active"
        : "idle";
  const blueprintPanel =
    chatOpen && blueprintHost ? (
      <CanvasPanel
        id="vox-chat"
        title="Blueprint chat"
        closeLabel="Close chat"
        icon={<VoxStatusLogo size={24} state={chatLogoState} />}
        onClose={() => {
          toggleChat();
          document.getElementById("vox-chat-trigger")?.focus();
        }}
      >
        <div className="min-h-0 min-w-0 flex-1" ref={blueprintHost} />
      </CanvasPanel>
    ) : null;
  return (
    <CanvasWorkbench
      dock
      id="vox-chat"
      widthKey="vox.chat.width"
      resizeLabel="Resize Vox chat"
      panel={
        chatOpen && !blueprintHost ? (
          <CanvasPanel
            id="vox-chat"
            title="Chat with Vox"
            closeLabel="Close chat"
            focusOnOpen={!isActive}
            icon={<VoxStatusLogo size={24} state={chatLogoState} />}
            onClose={() => {
              toggleChat();
              document.getElementById("vox-chat-trigger")?.focus();
            }}
            footer={
              <>
                {failure && (
                  <p role="alert" className="mb-2 text-xs text-danger">
                    {failure}
                  </p>
                )}
                <form
                  className="flex items-center gap-2 rounded-xl border border-ink/10 bg-ink/[0.04] px-3 focus-within:border-ring"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (!message.trim() || sending || !isActive) return;
                    const text = message.trim();
                    const id = Date.now();
                    setSending(true);
                    try {
                      await invoke("send_desktop_text", { text });
                      setMessages((items) => [
                        ...items,
                        { id, text, state: "sent" },
                      ]);
                      setMessage("");
                      setMessageError("");
                    } catch (cause) {
                      setMessages((items) => [
                        ...items,
                        { id, text, state: "failed" },
                      ]);
                      setMessageError(String(cause));
                    } finally {
                      setSending(false);
                    }
                  }}
                >
                  <input
                    aria-label="Message Vox"
                    autoFocus={isActive}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    disabled={!isActive || sending}
                    placeholder={
                      connecting
                        ? "Connecting…"
                        : isActive
                          ? "Message Vox…"
                          : "Start a voice session to chat"
                    }
                    className="h-10 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={!isActive || sending || !message.trim()}
                    className={iconButton}
                  >
                    <ArrowUp size={17} />
                  </button>
                </form>
              </>
            }
          >
            <Conversation
              aria-label="Messages sent to Vox"
              className="min-h-0 flex-1"
            >
              <ConversationContent className="min-h-full">
                {messages.length === 0 ? (
                  <ConversationEmptyState
                    title="What would you like to do?"
                    description="Type to Vox while keeping your workspace in view."
                    icon={
                      <span className="flex size-12 items-center justify-center rounded-full border-2 border-dashed border-ink/20">
                        <MessageCircle size={20} />
                      </span>
                    }
                  />
                ) : (
                  messages.map((item) => (
                    <Message key={item.id} from="user" className="py-2">
                      <MessageContent
                        variant="flat"
                        className="whitespace-pre-wrap break-words text-xs leading-relaxed"
                      >
                        <p>{item.text}</p>
                        <span
                          className={`text-[10px] ${item.state === "failed" ? "text-danger" : "text-muted-foreground"}`}
                        >
                          {item.state === "failed" ? "Not sent" : "Sent to Vox"}
                        </span>
                      </MessageContent>
                    </Message>
                  ))
                )}
              </ConversationContent>
              <ConversationScrollButton aria-label="Scroll to latest message" />
            </Conversation>
          </CanvasPanel>
        ) : (
          blueprintPanel
        )
      }
    >
      {children}
    </CanvasWorkbench>
  );
}

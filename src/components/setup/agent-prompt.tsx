import { InlineBlueprint } from "../blueprint/prompt";
import { useState, type FormEvent } from "react";
import { MeetingReferences } from "../meetings/meeting-discovery";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { askAgent, type CoreAccount } from "./core-connector-accounts";
import { type ModuleDefinition } from "./setup-model";

export function AgentPrompt({
  onOpenMeeting,
  label,
  sources,
  catalog,
}: {
  onOpenMeeting?: (id: string, at?: number) => void;
  label: string;
  sources: readonly CoreAccount[];
  catalog: readonly ModuleDefinition[];
}) {
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState<Awaited<ReturnType<typeof askAgent>>>();
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);
  const [source, setSource] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !message.trim()) return;
    setSending(true);
    setReply(undefined);
    setError(false);
    try {
      const activitySource = sources.find(
        ({ instance_id }) => instance_id === source,
      )?.instance_id;
      setSource("");
      setReply(await askAgent(message.trim(), activitySource));
    } catch {
      setError(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <form className="grid gap-2" onSubmit={(event) => void submit(event)}>
        <label className="grid gap-1 text-xs font-medium">
          Message {label}
          <Textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={2_000}
            required
          />
        </label>
        {sources.length > 0 && (
          <label className="grid gap-1 text-xs font-medium">
            Use a source for this message
            <select
              className="min-w-0 rounded-md border bg-background p-2"
              value={source}
              disabled={sending}
              onChange={(event) => setSource(event.target.value)}
            >
              <option value="">No source selected</option>
              {sources.map((account) => (
                <option key={account.instance_id} value={account.instance_id}>
                  {catalog.find((module) => module.id === account.provider)
                    ?.label ?? account.provider}{" "}
                  · {account.display_name || account.account_id}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={sending || !message.trim()}
        >
          {sending ? "Sending…" : "Send"}
        </Button>
        <div role="status" className="whitespace-pre-wrap break-words text-sm">
          {reply?.reply}
          {reply && onOpenMeeting && (
            <MeetingReferences
              references={reply.references}
              onOpen={onOpenMeeting}
            />
          )}
          {error && `${label} could not respond. Try again.`}
        </div>
      </form>
      <InlineBlueprint />
    </>
  );
}

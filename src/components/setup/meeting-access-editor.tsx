import { useEffect, useId, useState } from "react";
import { Switch } from "radix-ui";
import { WorkspaceState, StateRows } from "@/components/ui/workspace-state";
import { Button } from "@/components/ui/button";
import {
  getMeetingAccess,
  setMeetingAccess,
  type MeetingAccess,
} from "./core-connector-accounts";

const permissions = [
  {
    key: "summary",
    label: "Summaries",
    description: "Decisions, highlights, and follow-ups.",
  },
  {
    key: "transcript",
    label: "Transcripts",
    description: "What was said during the meeting.",
  },
] as const;

export function MeetingAccessEditor() {
  const id = useId();
  const [draft, setDraft] = useState<MeetingAccess>();
  const [saved, setSaved] = useState<MeetingAccess>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void getMeetingAccess().then(
      (access) => {
        if (active) {
          setSaved(access);
          setDraft(access);
        }
      },
      () => {
        if (active) setLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  async function save(access: MeetingAccess) {
    setSaving(true);
    setNotice("");
    try {
      const update = {
        summary: access.summary !== saved?.summary ? access.summary : undefined,
        transcript:
          access.transcript !== saved?.transcript
            ? access.transcript
            : undefined,
      };
      const result = await setMeetingAccess(update);
      setSaved(result);
      setDraft(result);
      setNotice("Meeting access saved.");
    } catch {
      setNotice("Could not save meeting access. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={id + "-title"} className="space-y-4 text-sm">
      <div className="space-y-1">
        <h3 id={id + "-title"} className="font-heading font-semibold">
          Agent access
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Choose what Vox can search in chat and desktop voice calls. Shared
          passages can be sent to Gemini for search and answers.
        </p>
      </div>
      {!draft &&
        (loadFailed ? (
          <WorkspaceState
            error
            title="Couldn’t load meeting access"
            onRetry={() => {
              setLoadFailed(false);
              setLoadAttempt((current) => current + 1);
            }}
          />
        ) : (
          <StateRows
            label="Loading meeting access…"
            count={2}
            className="rounded-lg border border-border"
          />
        ))}
      {draft && (
        <>
          <fieldset
            aria-labelledby={id + "-title"}
            disabled={saving}
            className="divide-y divide-border rounded-lg border border-border bg-surface-raised"
          >
            {permissions.map(({ key, label, description }) => {
              const switchId = id + "-" + key;
              return (
                <div key={key} className="flex items-center gap-3 px-3 py-3">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={switchId}
                      className="block w-fit cursor-pointer font-medium"
                    >
                      {label}
                    </label>
                    <p
                      id={switchId + "-description"}
                      className="mt-0.5 text-xs leading-relaxed text-muted-foreground"
                    >
                      {description}
                    </p>
                  </div>
                  <Switch.Root
                    id={switchId}
                    aria-describedby={switchId + "-description"}
                    className="inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-muted-foreground/40 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised disabled:cursor-default disabled:opacity-50 data-[state=checked]:bg-primary"
                    checked={draft[key]}
                    disabled={saving}
                    onCheckedChange={(checked) =>
                      setDraft(
                        (current) => current && { ...current, [key]: checked },
                      )
                    }
                  >
                    <Switch.Thumb className="size-4 rounded-full bg-background transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground motion-reduce:transition-none" />
                  </Switch.Root>
                </div>
              );
            })}
          </fieldset>
          <Button
            size="sm"
            disabled={
              saving ||
              (draft.summary === saved?.summary &&
                draft.transcript === saved?.transcript)
            }
            onClick={() => void save(draft)}
          >
            {saving ? "Saving…" : "Save access"}
          </Button>
        </>
      )}
      <p role="status" className="text-xs text-muted-foreground empty:hidden">
        {notice}
      </p>
    </section>
  );
}

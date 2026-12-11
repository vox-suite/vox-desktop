import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getMeetingAccess,
  setMeetingAccess,
  type MeetingAccess,
} from "./core-connector-accounts";

export function MeetingAccessEditor() {
  const [draft, setDraft] = useState<MeetingAccess>();
  const [saved, setSaved] = useState<MeetingAccess>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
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
        if (active)
          setNotice(
            "Could not load meeting access. Reopen this node to retry.",
          );
      },
    );
    return () => {
      active = false;
    };
  }, []);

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
    <section aria-label="Meeting access" className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        Allow your agent to use the selected content when you ask about a
        meeting in Desktop.
      </p>
      {draft && (
        <fieldset disabled={saving} className="space-y-2">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.summary}
              onChange={(event) =>
                setDraft({ ...draft, summary: event.target.checked })
              }
            />
            Allow summaries
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.transcript}
              onChange={(event) =>
                setDraft({ ...draft, transcript: event.target.checked })
              }
            />
            Allow transcripts
          </label>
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
        </fieldset>
      )}
      <p role="status">{notice || (!draft && "Loading meeting access…")}</p>
    </section>
  );
}

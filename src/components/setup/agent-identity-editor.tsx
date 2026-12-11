import { PhoneIdentityLink } from "./phone-identity-link";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getAgentIdentity,
  saveAgentIdentity,
  type AgentIdentity,
} from "./core-connector-accounts";

const personas = [
  ["calm_colleague", "Calm colleague"],
  ["mature_man", "Mature man"],
  ["clever_child", "Clever child"],
];
const voices = [
  ["aai-kyla", "Kyla · American English"],
  ["aai-peter", "Peter · American English"],
  ["aai-titus", "Titus · American English"],
  ["aai-buford", "Buford · British English, older male"],
  ["aai-carrie", "Carrie · British English"],
];

export function AgentIdentityEditor({
  showPhoneSettings = true,
}: { showPhoneSettings?: boolean } = {}) {
  const [draft, setDraft] = useState<AgentIdentity>();
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    getAgentIdentity()
      .then((value) => {
        if (active) setDraft(value);
      })
      .catch(() => {
        if (active) setStatus("Couldn’t load the agent identity.");
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setStatus("");
    try {
      setDraft(await saveAgentIdentity({ ...draft, name: draft.name.trim() }));
      setStatus("Identity saved.");
    } catch {
      setStatus("Couldn’t save the identity. Check the name and try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!draft)
    return (
      <div className="space-y-2 text-sm" role="status">
        {status || "Loading identity…"}
        {status && (
          <Button
            variant="outline"
            onClick={() => {
              setStatus("");
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        )}
      </div>
    );
  function change(field: keyof AgentIdentity, value: string) {
    setStatus("");
    setDraft((current) => current && { ...current, [field]: value });
  }
  return (
    <>
      <form onSubmit={save}>
        <fieldset disabled={saving} className="grid gap-4 text-sm">
          <label className="grid gap-1.5">
            Name
            <Input
              required
              maxLength={32}
              value={draft.name}
              onChange={(e) => change("name", e.target.value)}
              pattern={"[\\p{L} '’\\-]{1,32}"}
              title="Use letters, spaces, apostrophes, or hyphens."
            />
          </label>
          {(["persona", "voice"] as const).map((field) => (
            <div key={field} className="grid gap-1.5">
              <label htmlFor={`agent-identity-${field}`}>
                {field === "persona" ? "Persona" : "Speaking voice"}
              </label>
              <select
                id={`agent-identity-${field}`}
                className="h-9 rounded-md border bg-background px-2"
                value={draft[field]}
                onChange={(e) => change(field, e.target.value)}
              >
                {(field === "persona" ? personas : voices).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>
          ))}
          <Button type="submit" disabled={!draft.name.trim()}>
            {saving ? "Saving…" : "Save identity"}
          </Button>
          {status && <p role="status">{status}</p>}
        </fieldset>
      </form>
      {showPhoneSettings && <PhoneIdentityLink />}
    </>
  );
}

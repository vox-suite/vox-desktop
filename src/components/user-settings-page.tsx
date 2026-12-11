import { useEffect, useState } from "react";
import { platform } from "@/platform";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { AgentIdentityEditor } from "@/components/setup/agent-identity-editor";
import { PhoneIdentityLink } from "@/components/setup/phone-identity-link";

export function UserSettingsPage({
  accountLabel,
  userName,
  avatarUrl,
  usesSupabase,
  showMeetingRecording,
  onSignOut,
}: {
  accountLabel: string;
  userName?: string | null;
  avatarUrl?: string | null;
  usesSupabase: boolean;
  showMeetingRecording: boolean;
  onSignOut: () => void;
}) {
  const name = userName || accountLabel;

  return (
    <PageContainer aria-label="Settings">
      <PageHeader className="h-16 px-6">
        <h1 className="text-base font-semibold">Settings</h1>
      </PageHeader>
      <PageBody className="overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-6">
          <section
            aria-label="Account"
            className="rounded-xl border bg-card p-5"
          >
            <h2 className="mb-4 font-medium">Account</h2>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar className="size-10">
                {avatarUrl && (
                  <AvatarImage
                    src={avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                )}
                <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-medium">{name}</p>
                {name !== accountLabel && (
                  <p className="break-all text-sm text-muted-foreground">
                    {accountLabel}
                  </p>
                )}
              </div>
              <Button variant="outline" onClick={onSignOut}>
                Sign out
              </Button>
            </div>
          </section>
          {showMeetingRecording && <AutoMeetingRecordingSetting />}
          {usesSupabase && (
            <>
              <section
                aria-label="Phone number"
                className="space-y-2 rounded-xl border bg-card p-5"
              >
                <h2 className="font-medium">Phone number</h2>
                <PhoneIdentityLink inline />
              </section>
              <section
                aria-label="Agent identity"
                className="space-y-3 rounded-xl border bg-card p-5"
              >
                <h2 className="font-medium">Agent identity</h2>
                <AgentIdentityEditor showPhoneSettings={false} />
              </section>
            </>
          )}
        </div>
      </PageBody>
    </PageContainer>
  );
}

function AutoMeetingRecordingSetting() {
  const recording = platform().meetings?.autoRecording;
  const [preference, setPreference] = useState<{
    supported: boolean;
    enabled: boolean;
  }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!recording) return;
    let mounted = true;
    void recording.get().then(
      (value) => {
        if (mounted) setPreference(value);
      },
      () => {
        if (mounted) setError("Could not load the recording setting.");
      },
    );
    return () => {
      mounted = false;
    };
  }, [recording]);

  if (!recording || (preference && !preference.supported)) return null;
  return (
    <section aria-label="Meetings" className="rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="auto-record-meetings" className="text-sm font-medium">
            Automatically record meetings
          </h2>
          <p
            id="auto-record-description"
            className="mt-1 text-sm text-muted-foreground"
          >
            While Vox is open, record your microphone and computer audio on
            detected calls. Vox transcribes locally and uses the transcript to
            generate a personal summary with Vox’s cloud text model. The first
            recording may need a speech model download.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          className="relative mt-1 h-5 w-9 shrink-0 rounded-full bg-muted-foreground/40 transition-colors aria-checked:bg-primary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2"
          aria-labelledby="auto-record-meetings"
          aria-describedby="auto-record-description"
          aria-checked={preference?.enabled ?? false}
          disabled={saving || !preference}
          onClick={async () => {
            if (!preference || saving) return;
            const enabled = !preference.enabled;
            setSaving(true);
            setError("");
            try {
              await recording.set(enabled);
              setPreference({ ...preference, enabled });
            } catch {
              setError("Could not save the recording setting. Try again.");
            } finally {
              setSaving(false);
            }
          }}
        >
          <span
            aria-hidden="true"
            className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white transition-transform ${preference?.enabled ? "translate-x-4" : ""}`}
          />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

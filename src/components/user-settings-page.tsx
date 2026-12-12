import { useEffect, useState } from "react";
import { AudioLines, LogOut, Phone } from "lucide-react";
import { Switch } from "radix-ui";
import { platform } from "@/platform";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon-tile";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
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
        <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
      </PageHeader>
      <PageBody className="@container/settings">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-7 px-4 py-6 @sm/settings:px-6 @sm/settings:py-8">
          <section aria-labelledby="settings-account" className="grid gap-3">
            <h2
              id="settings-account"
              className="font-heading text-sm font-semibold"
            >
              Account
            </h2>
            <Card className="bg-surface px-4 @sm/settings:px-5">
              <div className="flex flex-wrap items-center gap-4">
                <Avatar className="size-11 shrink-0">
                  {avatarUrl && (
                    <AvatarImage
                      src={avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <AvatarFallback>
                    {name.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="wrap-anywhere font-medium">{name}</p>
                  {name !== accountLabel && (
                    <p className="mt-0.5 wrap-anywhere text-xs text-muted-foreground">
                      {accountLabel}
                    </p>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={onSignOut}>
                  <LogOut aria-hidden />
                  Sign out
                </Button>
              </div>
            </Card>
          </section>
          {(usesSupabase || showMeetingRecording) && (
            <section
              aria-labelledby="settings-preferences"
              className="grid gap-3"
            >
              <h2
                id="settings-preferences"
                className="font-heading text-sm font-semibold"
              >
                Preferences
              </h2>
              <Card className="divide-y divide-border bg-surface [--card-spacing:--spacing(0)]">
                {usesSupabase && (
                  <section
                    aria-labelledby="settings-phone"
                    className="flex items-start gap-3 p-4 @sm/settings:px-5"
                  >
                    <IconTile>
                      <Phone aria-hidden />
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <h3 id="settings-phone" className="mb-1 font-medium">
                        Phone number
                      </h3>
                      <PhoneIdentityLink inline />
                    </div>
                  </section>
                )}
                {showMeetingRecording && <AutoMeetingRecordingSetting />}
              </Card>
            </section>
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
    <section
      aria-labelledby="auto-record-meetings"
      className="p-4 @sm/settings:px-5"
    >
      <div className="flex items-start gap-3">
        <IconTile>
          <AudioLines aria-hidden />
        </IconTile>
        <div className="min-w-0 flex-1">
          <h3 id="auto-record-meetings" className="font-medium">
            Automatically record meetings
          </h3>
          <p
            id="auto-record-description"
            className="mt-1 text-sm leading-relaxed text-muted-foreground"
          >
            Records detected calls while Vox is open. After each call, Vox sends
            microphone and computer audio to AssemblyAI for transcription and
            uses the transcript to create your summary.
          </p>
        </div>
        <Switch.Root
          className="mt-1 inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50 data-[state=checked]:bg-primary"
          aria-labelledby="auto-record-meetings"
          aria-describedby="auto-record-description"
          checked={preference?.enabled ?? false}
          disabled={saving || !preference}
          onCheckedChange={async (enabled) => {
            if (!preference || saving) return;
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
          <Switch.Thumb className="size-4 rounded-full bg-background transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground" />
        </Switch.Root>
      </div>
      {error && (
        <p role="alert" className="mt-2 pl-11 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

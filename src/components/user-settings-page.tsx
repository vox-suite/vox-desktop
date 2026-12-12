import { useEffect, useState } from "react";
import { AudioLines, LogOut, Phone } from "lucide-react";
import { Switch } from "radix-ui";
import { platform } from "@/platform";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
        <div className="mx-auto grid w-full max-w-5xl items-start gap-5 px-4 py-5 @sm/settings:px-6 @xl/settings:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)] @xl/settings:gap-6 @xl/settings:py-8">
          <Card
            aria-labelledby="settings-account"
            className="bg-surface [--card-spacing:--spacing(5)]"
          >
            <CardHeader>
              <h2
                id="settings-account"
                className="font-heading text-base font-semibold"
              >
                Account
              </h2>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-center gap-3 @xl/settings:flex-col @xl/settings:items-start">
                <Avatar className="size-12">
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
              </div>
              <Button
                variant="ghost"
                className="mt-4 -ml-2 text-muted-foreground"
                onClick={onSignOut}
              >
                <LogOut aria-hidden />
                Sign out
              </Button>
            </CardContent>
          </Card>
          {(usesSupabase || showMeetingRecording) && (
            <div className="grid min-w-0 gap-5">
              {usesSupabase && (
                <Card
                  aria-labelledby="settings-phone"
                  className="[--card-spacing:--spacing(5)]"
                >
                  <CardHeader>
                    <div className="flex items-center gap-3">
                      <IconTile>
                        <Phone aria-hidden />
                      </IconTile>
                      <h2
                        id="settings-phone"
                        className="font-heading text-base font-semibold"
                      >
                        Phone number
                      </h2>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <PhoneIdentityLink inline />
                  </CardContent>
                </Card>
              )}
              {showMeetingRecording && <AutoMeetingRecordingSetting />}
            </div>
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
    <Card
      aria-labelledby="auto-record-meetings"
      className="[--card-spacing:--spacing(5)]"
    >
      <CardHeader>
        <div className="flex items-start gap-3">
          <IconTile>
            <AudioLines aria-hidden />
          </IconTile>
          <div className="min-w-0 flex-1">
            <h2
              id="auto-record-meetings"
              className="font-heading text-base font-semibold"
            >
              Automatically record meetings
            </h2>
            <p
              id="auto-record-description"
              className="mt-1 text-sm leading-relaxed text-muted-foreground"
            >
              Vox records detected calls while the app is open. It transcribes
              your microphone and computer audio locally, then sends the
              transcript to Vox’s cloud text model for a summary.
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
      </CardHeader>
      {error && (
        <CardContent>
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        </CardContent>
      )}
    </Card>
  );
}

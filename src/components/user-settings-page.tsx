import { useEffect, useState } from "react";
import { AudioLines, LogOut, Phone } from "lucide-react";
import { Switch } from "radix-ui";
import { platform } from "@/platform";
import type { AutoRecordingSource } from "@/features/meetings/types";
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
import { AccentPicker } from "./shell/accent-picker";
import { RecordingControls } from "@/components/meetings/recording-controls";

export function UserSettingsPage({
  accountId,
  accountLabel,
  userName,
  avatarUrl,
  usesSupabase,
  showMeetingRecording,
  onSignOut,
}: {
  accountId: string;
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
      <PageHeader>
        <h1 className="vox-page-title">Settings</h1>
      </PageHeader>
      <PageBody className="@container/settings">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-4 py-6 @sm/settings:px-6 @sm/settings:py-8">
          <section aria-labelledby="settings-account" className="grid gap-3">
            <h2 id="settings-account" className="vox-section-title">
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
          <section aria-labelledby="settings-appearance" className="grid gap-3">
            <h2 id="settings-appearance" className="vox-section-title">
              Appearance
            </h2>
            <Card className="bg-surface px-4 @sm/settings:px-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-medium">Accent color</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Applies to the Vox orb, controls and workspace.
                  </p>
                </div>
                <AccentPicker />
              </div>
            </Card>
          </section>
          {(usesSupabase || showMeetingRecording) && (
            <section
              aria-labelledby="settings-preferences"
              className="grid gap-3"
            >
              <h2 id="settings-preferences" className="vox-section-title">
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
                {showMeetingRecording && (
                  <div className="p-4 @sm/settings:px-5">
                    <RecordingControls accountId={accountId} compact />
                  </div>
                )}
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
    sources: AutoRecordingSource[];
    skip_next: boolean;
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
    let unsubscribe: (() => void) | undefined;
    void recording
      .onSkipConsumed?.(() => {
        if (mounted)
          setPreference((value) => value && { ...value, skip_next: false });
      })
      .then((remove) => {
        if (mounted) unsubscribe = remove;
        else remove();
      })
      .catch(() => {});
    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [recording]);

  if (!recording || (preference && !preference.supported)) return null;

  async function savePreference(
    enabled: boolean,
    sources: AutoRecordingSource[],
  ) {
    if (!recording || !preference || saving) return;
    setSaving(true);
    setError("");
    try {
      await recording.set(enabled, sources);
      setPreference(
        (value) =>
          value && {
            ...value,
            enabled,
            sources,
            skip_next: enabled && value.skip_next,
          },
      );
    } catch {
      setError("Could not save the recording setting. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleSkip() {
    if (!recording?.skipNext || !preference || saving) return;
    const skipNext = !preference.skip_next;
    setSaving(true);
    setError("");
    try {
      await recording.skipNext(skipNext);
      setPreference(await recording.get());
    } catch {
      setError("Could not update which call to skip. Try again.");
    } finally {
      setSaving(false);
    }
  }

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
            On by default. Vox detects calls from audio activity in the apps
            below while Vox is open. During a call, Vox sends 30-second clips of
            microphone and computer audio to Gemini. Hindi appears in Roman
            Hinglish. After the call, Vox highlights decisions, open questions
            and blockers in your recap and suggests tasks for your commitments.
          </p>
        </div>
        <Switch.Root
          className="mt-1 inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50 data-[state=checked]:bg-primary"
          aria-labelledby="auto-record-meetings"
          aria-describedby="auto-record-description"
          checked={preference?.enabled ?? false}
          disabled={saving || !preference}
          onCheckedChange={(enabled) => {
            if (preference) void savePreference(enabled, preference.sources);
          }}
        >
          <Switch.Thumb className="size-4 rounded-full bg-background transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground" />
        </Switch.Root>
      </div>
      {preference && (
        <fieldset className="ml-11 mt-3 space-y-2" disabled={saving}>
          <legend className="text-xs font-medium">Apps to detect</legend>
          {(
            [
              ["zoom", "Zoom"],
              ["slack", "Slack huddles"],
              ["browser", "Supported browsers"],
            ] as const
          ).map(([source, label]) => {
            const checked = preference.sources.includes(source);
            return (
              <label key={source} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={checked && preference.sources.length === 1}
                  onChange={() => {
                    const next = checked
                      ? preference.sources.filter((value) => value !== source)
                      : [...preference.sources, source];
                    void savePreference(preference.enabled, next);
                  }}
                />
                {label}
              </label>
            );
          })}
        </fieldset>
      )}
      {preference?.enabled && recording.skipNext && (
        <div className="mt-3 space-y-2 pl-11">
          <Button
            size="xs"
            variant="outline"
            disabled={saving}
            onClick={() => void toggleSkip()}
          >
            {preference.skip_next ? "Cancel skip" : "Skip next detected call"}
          </Button>
          {preference.skip_next && (
            <p className="text-xs text-muted-foreground" role="status">
              Vox will skip the next detected call while this app is open.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 pl-11 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

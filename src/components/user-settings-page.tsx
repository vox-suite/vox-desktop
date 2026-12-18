import { useEffect, useState } from "react";
import {
  Wallet,
  CalendarClock,
  AudioLines,
  LogOut,
  Phone,
  Video,
  MessagesSquare,
  Globe,
  Check,
  SkipForward,
  RotateCcw,
} from "lucide-react";
import { useWidgets } from "@/features/home/surface";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "radix-ui";
import { platform } from "@/platform";
import type { AutoRecordingSource } from "@/features/meetings/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ThemePicker } from "./shell/theme-picker";
import { Skeleton } from "@/components/ui/skeleton";
import { IconTile } from "@/components/ui/icon-tile";
import {
  PageBody,
  PageContainer,
  PageHeader,
} from "@/components/ui/page-container";
import { PhoneIdentityLink } from "@/components/setup/phone-identity-link";
import { AccentPicker } from "./shell/accent-picker";
import { RecordingControls } from "@/components/meetings/recording-controls";
import { useAppUpdate } from "@/hooks/use-app-update";
import "./settings.css";

function DesktopUpdates() {
  const update = useAppUpdate();
  return (
    <section aria-labelledby="settings-updates">
      <h2 id="settings-updates" className="vox-section-title">
        Software updates
      </h2>
      <div className="settings-row settings-accent">
        <div>
          <h3>Vox Desktop · v{__APP_VERSION__}</h3>
          <p role="status">{update.message}</p>
        </div>
        <Button
          size="sm"
          variant="glass"
          disabled={update.busy}
          onClick={update.latest ? update.install : update.check}
        >
          {update.installing
            ? "Updating…"
            : update.latest
              ? "Restart to update"
              : "Check for updates"}
        </Button>
      </div>
    </section>
  );
}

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

  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  return (
    <Tabs defaultValue="general" asChild>
      <PageContainer aria-label="Settings" className="gap-0">
        <PageHeader>
          <h1 className="vox-page-title">Settings</h1>
          {showMeetingRecording && (
            <TabsList aria-label="Settings sections" className="no-drag">
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="home">Home</TabsTrigger>
            </TabsList>
          )}
        </PageHeader>
        <PageBody className="settings-body no-drag">
          <TabsContent value="general" className="settings-content">
            <section aria-labelledby="settings-appearance">
              <h2 id="settings-appearance" className="vox-section-title">
                Appearance
              </h2>
              <ThemePicker />
              <div className="settings-row settings-accent">
                <div>
                  <h3>Accent color</h3>
                  <p>Changes the Vox orb, controls and highlights.</p>
                </div>
                <AccentPicker />
              </div>
            </section>
            {showMeetingRecording && (
              <section aria-labelledby="settings-recording">
                <h2 id="settings-recording" className="vox-section-title">
                  Meeting recording
                </h2>
                <AutoMeetingRecordingSetting />
                <RecordingControls accountId={accountId} compact />
              </section>
            )}
            <DesktopUpdates />
            <section aria-labelledby="settings-account">
              <h2 id="settings-account" className="vox-section-title">
                Account
              </h2>
              <div className="settings-row settings-profile">
                <Avatar className="size-10 shrink-0">
                  {avatarUrl && (
                    <AvatarImage
                      src={avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <AvatarFallback className="bg-selected text-action">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <h3 className="wrap-anywhere">{name}</h3>
                  {name !== accountLabel && (
                    <p className="wrap-anywhere">{accountLabel}</p>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={onSignOut}>
                  <LogOut aria-hidden />
                  Sign out
                </Button>
              </div>
              {usesSupabase && (
                <section
                  aria-labelledby="settings-phone"
                  className="settings-row settings-phone"
                >
                  <IconTile className="size-10 rounded-full">
                    <Phone aria-hidden />
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <h3 id="settings-phone">Phone number</h3>
                    <PhoneIdentityLink inline />
                  </div>
                </section>
              )}
            </section>
          </TabsContent>
          {showMeetingRecording && (
            <TabsContent value="home" className="settings-content">
              <WidgetSettings accountId={accountId} />
            </TabsContent>
          )}
        </PageBody>
      </PageContainer>
    </Tabs>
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
  const [attempt, retry] = useState(0);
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
  }, [recording, attempt]);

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
    <section aria-labelledby="auto-record-meetings" className="settings-auto">
      <div className="settings-row">
        <h3 id="auto-record-meetings">Automatically record meetings</h3>
        {preference ? (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-xs" role="status">
              {saving ? "Saving…" : preference.enabled ? "On" : "Off"}
            </span>
            <Switch.Root
              className="settings-switch"
              aria-labelledby="auto-record-meetings"
              aria-describedby="auto-record-description"
              checked={preference.enabled}
              disabled={saving}
              onCheckedChange={(enabled) =>
                void savePreference(enabled, preference.sources)
              }
            >
              <Switch.Thumb />
            </Switch.Root>
          </div>
        ) : (
          !error && (
            <Skeleton className="h-5 w-9 rounded-full motion-reduce:animate-none" />
          )
        )}
      </div>
      <p id="auto-record-description">
        When enabled, Vox detects calls in the selected apps while it’s open and
        sends clips of up to five minutes of microphone and computer audio to
        Gemini for transcription.
      </p>
      {preference && (
        <fieldset className="settings-sources" disabled={saving}>
          <legend className="sr-only">Apps to detect</legend>
          {(
            [
              ["zoom", "Zoom", Video],
              ["slack", "Slack huddles", MessagesSquare],
              ["browser", "Supported browsers", Globe],
            ] as const
          ).map(([source, label, Icon]) => {
            const checked = preference.sources.includes(source);
            const last = checked && preference.sources.length === 1;
            return (
              <label
                key={source}
                title={last ? "Keep at least one app selected" : undefined}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={checked}
                  disabled={last}
                  onChange={() => {
                    const next = checked
                      ? preference.sources.filter((value) => value !== source)
                      : [...preference.sources, source];
                    void savePreference(preference.enabled, next);
                  }}
                />
                <span>
                  <Icon aria-hidden />
                  {label}
                  <span aria-hidden>
                    {checked && <Check strokeWidth={3} />}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {preference?.sources.length === 1 && (
        <p>Select another app before removing the last one.</p>
      )}
      <div className="settings-options">
        {recording.setupAdapter && (
          <details className="settings-disclosure">
            <summary>
              <AudioLines aria-hidden />
              Mute detection and speaker names
            </summary>
            <p>
              For Google Meet in Chrome, open chrome://extensions, enable
              Developer mode, choose Load unpacked and select the meet folder.
              Reload Meet. During automatic Chrome recordings Vox excludes your
              mic when it cannot read Meet’s mute state, including calls on
              other sites.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void recording
                  .setupAdapter?.("meet")
                  .catch(() =>
                    setError("Could not open the Meet extension folder."),
                  )
              }
            >
              Show Meet extension
            </Button>
            <p>
              For Slack huddles on macOS 27.3 or later, open Privacy &amp;
              Security → System &amp; App Protection Override and allow Vox to
              access Slack only. On older Macs, allow Vox in Accessibility. Vox
              reads call controls and speaking indicators. If the mute state is
              unavailable during a huddle, Vox excludes your mic.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void recording
                  .setupAdapter?.("slack")
                  .catch(() =>
                    setError("Could not open Accessibility settings."),
                  )
              }
            >
              Open Accessibility settings
            </Button>
          </details>
        )}
        <details className="settings-disclosure">
          <summary>
            <AudioLines aria-hidden />
            Transcripts and recaps
          </summary>
          <p>
            Vox writes Hindi in Roman Hinglish. After a call, the recap
            highlights decisions, open questions and blockers. Vox suggests
            tasks for your commitments.
          </p>
        </details>
        {preference?.enabled && recording.skipNext && (
          <div className="settings-skip">
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void toggleSkip()}
            >
              {preference.skip_next ? <RotateCcw /> : <SkipForward />}
              {preference.skip_next ? "Cancel skip" : "Skip next detected call"}
            </Button>
            {preference.skip_next && (
              <p role="status">
                Vox will skip the next detected call while this app is open.
              </p>
            )}
          </div>
        )}
      </div>
      {error && (
        <div role="alert" className="text-sm text-destructive">
          {error}{" "}
          {!preference && (
            <Button
              size="sm"
              variant="link"
              onClick={() => {
                setError("");
                retry((count) => count + 1);
              }}
            >
              Retry
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function WidgetSettings({ accountId }: { accountId: string }) {
  const { spending, meetings, save } = useWidgets(accountId);
  return (
    <section aria-labelledby="widget-title">
      <h2 id="widget-title" className="vox-section-title">
        Home widgets
      </h2>
      <p className="text-muted-foreground">
        Choose what appears on Home on this Mac. Totals update when data changes
        and refresh every hour.
      </p>
      <div className="settings-widgets">
        {(
          [
            [
              "spending",
              Wallet,
              "Spent today",
              "Posted debits from connected accounts.",
              spending,
            ],
            [
              "meetings",
              CalendarClock,
              "Meeting time today",
              "Time in recorded meetings since midnight.",
              meetings,
            ],
          ] as const
        ).map(([key, Icon, name, description, checked]) => (
          <div key={key} className="widget-option" data-enabled={checked}>
            <div className="settings-row justify-between">
              <Icon aria-hidden className="size-5" />
              <Switch.Root
                className="settings-switch"
                aria-label={name}
                checked={checked}
                onCheckedChange={(value) =>
                  save({ spending, meetings, [key]: value })
                }
              >
                <Switch.Thumb />
              </Switch.Root>
            </div>
            <h3>{name}</h3>
            <p className="text-muted-foreground text-xs">{description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

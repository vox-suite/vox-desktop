import { WindowForegroundContext } from "@/hooks/use-window-foreground";
import { useContext, useEffect, useRef, useState } from "react";
import { platform } from "@/platform";
import {
  observePermissions,
  permissionStep,
  requestPermission,
  type Kind,
  type PermissionPort,
  type Snapshot,
} from "@/platform/permissions";
import { Button } from "@/components/ui/button";

const items: [Kind, string, string, string][] = [
  [
    "microphone",
    "Microphone",
    "Required to record your voice in meetings. Talk to Vox also uses it.",
    "Microphone",
  ],
  [
    "audio",
    "System audio",
    "Required to record other participants through your Mac’s audio output. Audio from other apps may also be recorded. Choose System Audio Recording Only for Vox. If Vox isn’t listed, macOS may ask when you first record a meeting.",
    "Screen & System Audio Recording",
  ],
  [
    "location",
    "Location",
    "Optional. Centers the Home map on your building. If unavailable, check that Location Services is on.",
    "Location Services",
  ],
  [
    "notifications",
    "Notifications",
    "Optional. Shows recording start and end alerts and account sync failures.",
    "Notifications → Vox",
  ],
  [
    "slack",
    "Meet and Slack controls",
    "Optional. Reads mute controls and speaker labels in Slack huddles and Google Meet. Vox uses browser Accessibility when the Chrome extension is unavailable.",
    "Accessibility",
  ],
];

export function PermissionSetup() {
  const port = platform().permissions;
  const [open, setOpen] = useState(false);
  if (!port) return null;
  return (
    <section aria-labelledby="permissions-title">
      <div className="settings-row settings-accent">
        <div>
          <h2 id="permissions-title" className="vox-section-title">
            macOS permissions
          </h2>
          <p>
            Review meeting audio, Meet and Slack controls, location and alerts.
          </p>
        </div>
        <Button
          size="sm"
          variant="glass"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Close guide" : "Set up permissions"}
        </Button>
      </div>
      {open && <Guide port={port} />}
    </section>
  );
}

function Guide({ port }: { port: PermissionPort }) {
  const foreground = useContext(WindowForegroundContext);
  const [snapshot, setSnapshot] = useState<Snapshot | null>();
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState<Kind>();
  const [checkedAudio, setCheckedAudio] = useState(false);
  const [busy, setBusy] = useState(false);
  const stopWatch = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopWatch.current?.(), []);

  function stopWaiting() {
    stopWatch.current?.();
    stopWatch.current = undefined;
    setWaiting(undefined);
  }

  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!foreground) return;
    const observer = observePermissions(port, (value) => {
      setSnapshot(value);
      if (waiting && value && !permissionStep(waiting, value).request)
        stopWaiting();
    });
    const refresh = () => void observer.refresh();
    refresh();
    const poll = waiting ? window.setInterval(refresh, 4000) : undefined;
    return () => {
      observer.dispose();
      clearInterval(poll);
    };
  }, [foreground, port, waiting, version]);

  async function act(kind: Kind, request: boolean) {
    setError("");
    if (request) {
      setWaiting(kind);
      stopWatch.current = requestPermission(
        port,
        kind,
        (message) => {
          stopWaiting();
          setError(message);
        },
        () => setVersion((v) => v + 1),
      );
      return;
    }
    setBusy(true);
    try {
      await port.action(kind, false);
    } catch {
      setError(
        "Couldn’t complete that step. Open System Settings manually using the path below, then refresh.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 grid gap-4">
      <p>
        For meetings, check the two audio permissions first. Setup won’t start
        recording. For denied access, enable Vox in System Settings and return
        here. Reopen Vox if macOS asks.
      </p>
      <div className="settings-row justify-between">
        <span role="status">
          {snapshot === undefined
            ? "Checking access…"
            : snapshot === null
              ? "Couldn’t read permissions. Try refreshing."
              : waiting
                ? "Respond to macOS, then refresh if needed."
                : snapshot.microphone === "allowed"
                  ? checkedAudio
                    ? "Audio review complete. Choose any optional features below."
                    : "Microphone allowed. Verify system audio manually."
                  : "Check Microphone first for meeting recording."}
        </span>
        {waiting && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              stopWaiting();
              setError(
                "Vox stopped waiting. Any open macOS prompt remains yours to answer.",
              );
            }}
          >
            Stop waiting
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setError("");
            setVersion((v) => v + 1);
          }}
        >
          Refresh permissions
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <ol className="grid gap-5">
        {items.map(([kind, name, why, pane], index) => {
          const { state, label, request } = permissionStep(
            kind,
            snapshot ?? undefined,
          );
          const scoped = kind === "slack" && state === "scoped";
          const path = scoped
            ? "System & App Protection Override (macOS 27.3 or later). Add Vox and select only the apps you use for calls, such as Slack or your Meet browser."
            : kind === "slack" && state === "unknown"
              ? "On macOS 27.3 or later, select your Meet browser or Slack in System & App Protection Override. On older versions, check Accessibility."
              : pane;
          const action =
            request && waiting !== kind ? "Request access" : "Open Settings";
          return (
            <li key={kind} className="settings-row">
              <div className="min-w-0 flex-1 basis-64">
                <h3>
                  {index + 1}. {name} ·{" "}
                  <span aria-live="polite">
                    {snapshot === undefined && kind !== "audio"
                      ? "Checking…"
                      : kind === "audio" && checkedAudio
                        ? "Confirmed by you"
                        : label}
                  </span>
                </h3>
                <p className="text-muted-foreground">{why}</p>
                {state !== "allowed" && (
                  <p className="mt-1 text-muted-foreground">
                    {kind !== "notifications" && "Privacy & Security → "}
                    {path}
                  </p>
                )}
                {kind === "audio" && (
                  <label className="mt-2 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checkedAudio}
                      onChange={(event) =>
                        setCheckedAudio(event.target.checked)
                      }
                    />
                    I verified audio-only access in Settings
                  </label>
                )}
                {state === "restricted" && (
                  <p>Contact your Mac administrator if you need access.</p>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  busy ||
                  snapshot === undefined ||
                  (request && !!waiting && waiting !== kind)
                }
                aria-label={action + " for " + name}
                onClick={() => void act(kind, request && waiting !== kind)}
              >
                {action}
              </Button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

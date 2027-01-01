import { useEffect, useSyncExternalStore } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { check as checkUpdate, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { platform } from "@/platform";

type AppUpdate = {
  version: string | null;
  required: boolean;
  latest: string | null;
  downloaded: boolean;
  busy: boolean;
  installing: boolean;
  message: string;
};

const RELEASES = "https://github.com/vox-suite/vox-desktop/releases/latest";
let state: AppUpdate = {
  version: isTauri() ? null : __APP_VERSION__,
  downloaded: false,
  required: false,
  latest: null,
  busy: false,
  installing: false,
  message: "Vox checks for updates every hour.",
};
let available: Update | null = null;
let installed = false;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(next: Partial<AppUpdate>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

async function canRestart() {
  try {
    if ((await invoke<boolean>("meeting_recorder_busy")) === false) return true;
    publish({
      message: "Wait for recording or transcription to finish, then try again.",
    });
  } catch {
    publish({ message: "Couldn't confirm the recorder is idle. Try again." });
  }
  return false;
}

async function install() {
  if (state.busy || !state.downloaded || (!available && !installed)) return;
  publish({ busy: true, installing: true });
  try {
    if (!(await canRestart())) return;
    if (available) {
      publish({ message: "Installing Vox…" });
      await available.install();
      installed = true;
      available = null;
      if (!(await canRestart())) return;
    }
    publish({ message: "Restarting Vox…" });
    await relaunch();
  } catch {
    if (installed) {
      publish({ message: "Update installed. Restart Vox to finish." });
    } else {
      await available?.close().catch(() => {});
      available = null;
      publish({
        latest: null,
        downloaded: false,
        message: "Installation failed. Check for updates to retry.",
      });
    }
  } finally {
    publish({ busy: false, installing: false });
  }
}

async function check() {
  if (state.busy || installed) return;
  publish({ busy: true, message: "Checking for updates…" });
  let candidate: Update | null = null;
  try {
    // Tauri release builds can override the package.json version.
    if (!state.version) {
      const version = await getVersion().catch(() => null);
      if (version) publish({ version });
    }
    // A policy endpoint failure must not prevent signed release discovery.
    if (state.version)
      void platform()
        .http.request<{ status: string }>({
          method: "GET",
          path: "/v1/app/version",
          query: { platform: "desktop", version: state.version },
        })
        .then(({ status }) =>
          publish({ required: status === "update_required" }),
        )
        .catch(() => {});
    candidate = await checkUpdate({ timeout: 30000 });
    if (candidate && candidate.version !== available?.version) {
      const version = candidate.version;
      let total = 0;
      let received = 0;
      let lastPercent = -1;
      publish({ message: `Downloading Vox ${version}…` });
      await candidate.download(
        (event) => {
          if (event.event === "Started") total = event.data.contentLength ?? 0;
          if (event.event !== "Progress" || !total) return;
          received += event.data.chunkLength;
          const percent = Math.min(100, Math.floor((100 * received) / total));
          if (percent !== lastPercent) {
            lastPercent = percent;
            publish({ message: `Downloading Vox ${version} · ${percent}%` });
          }
        },
        { timeout: 300000 },
      );
      await available?.close().catch(() => {});
      available = candidate;
      candidate = null;
    }
    publish({
      latest: available?.version ?? null,
      downloaded: !!available,
      message: available
        ? `Vox ${available.version} is ready to install.`
        : "Vox is up to date.",
    });
  } catch {
    publish({
      message: available
        ? `Vox ${available.version} is ready to install.`
        : candidate
          ? "Couldn't download or verify the update. Try again."
          : "Couldn't check for updates. Try again.",
    });
  } finally {
    await candidate?.close().catch(() => {});
    publish({ busy: false });
  }
}

export function useAppUpdate() {
  const update = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (!timer) {
      void check();
      timer = setInterval(() => void check(), 60 * 60 * 1000);
    }
  }, []);
  return {
    ...update,
    action: update.downloaded ? install : check,
    label: update.installing
      ? "Updating…"
      : update.downloaded
        ? "Restart to update"
        : "Check for updates",
    openReleases: () => void platform().browser?.openExternal(RELEASES),
  };
}

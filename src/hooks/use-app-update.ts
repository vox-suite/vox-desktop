import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { check as checkUpdate, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { platform } from "@/platform";

type AppUpdate = {
  required: boolean;
  latest: string | null;
  downloaded: boolean;
  ignored: string | null;
  busy: boolean;
  installing: boolean;
  message: string;
};

const RELEASES = "https://github.com/vox-suite/vox-desktop/releases/latest";
const ignoreKey = "vox.desktop.ignoredVersion";
function ignoredVersion() {
  try {
    return localStorage.getItem(ignoreKey);
  } catch {
    return null;
  }
}

let state: AppUpdate = {
  downloaded: false,
  ignored: ignoredVersion(),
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
    // A policy endpoint failure must not prevent signed release discovery.
    void platform()
      .http.request<{ status: string }>({
        method: "GET",
        path: "/v1/app/version",
        query: { platform: "desktop", version: __APP_VERSION__ },
      })
      .then(({ status }) => publish({ required: status === "update_required" }))
      .catch(() => {});
    candidate = await checkUpdate({ timeout: 30000 });
    if (
      !state.downloaded ||
      (candidate && candidate.version !== state.latest)
    ) {
      await available?.close().catch(() => {});
      available = candidate;
      candidate = null;
      publish({ latest: available?.version ?? null, downloaded: false });
    }
    publish({
      message: available
        ? `Vox ${available.version} is ${state.downloaded ? "ready to install" : "available"}.`
        : "Vox is up to date.",
    });
  } catch {
    publish({ message: "Couldn't check for updates. Try again." });
  } finally {
    await candidate?.close().catch(() => {});
    publish({ busy: false });
  }
}

function ignore() {
  if (state.busy || state.required || !state.latest) return;
  try {
    localStorage.setItem(ignoreKey, state.latest);
  } catch {
    /* Session only. */
  }
  publish({ ignored: state.latest });
}

async function download() {
  if (state.busy || !available || state.downloaded) return;
  const candidate = available;
  const version = candidate.version;
  try {
    localStorage.removeItem(ignoreKey);
  } catch {
    /* Session only. */
  }
  publish({ busy: true, ignored: null });
  try {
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
    publish({
      downloaded: true,
      message: `Vox ${version} is ready to install.`,
    });
  } catch {
    publish({ message: "Couldn't download or verify the update. Try again." });
  } finally {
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
    showNotice:
      !!update.latest && (update.required || update.ignored !== update.latest),
    ignore,
    action: update.downloaded ? install : update.latest ? download : check,
    label: update.installing
      ? "Updating…"
      : update.downloaded
        ? "Restart to update"
        : update.latest
          ? "Download"
          : "Check for updates",
    openReleases: () => void platform().browser?.openExternal(RELEASES),
  };
}

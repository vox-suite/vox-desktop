import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { check as checkUpdate, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { platform } from "@/platform";

type AppUpdate = {
  required: boolean;
  latest: string | null;
  busy: boolean;
  installing: boolean;
  message: string;
};

const RELEASES = "https://github.com/vox-suite/vox-desktop/releases/latest";
let state: AppUpdate = {
  required: false,
  latest: null,
  busy: false,
  installing: false,
  message: "Vox checks for updates every hour.",
};
let ready: Update | null = null;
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
  if (state.busy || (!ready && !installed)) return;
  publish({ busy: true, installing: true });
  try {
    if (!(await canRestart())) return;
    if (ready) {
      publish({ message: "Installing Vox…" });
      await ready.install();
      installed = true;
      ready = null;
      if (!(await canRestart())) return;
    }
    publish({ message: "Restarting Vox…" });
    await relaunch();
  } catch {
    if (installed) {
      publish({ message: "Update installed. Restart Vox to finish." });
    } else {
      await ready?.close().catch(() => {});
      ready = null;
      publish({
        latest: null,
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
    if (candidate && candidate.version !== ready?.version) {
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
      await ready?.close().catch(() => {});
      ready = candidate;
      candidate = null;
    }
    publish({
      latest: ready?.version ?? null,
      message: ready
        ? `Vox ${ready.version} is ready to install.`
        : "Vox is up to date.",
    });
  } catch {
    publish({
      message: ready
        ? `Vox ${ready.version} is ready to install.`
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
    check,
    install,
    download: () => void platform().browser?.openExternal(RELEASES),
  };
}

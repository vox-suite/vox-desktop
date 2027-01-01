import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { LiveEvent, Platform } from "@/platform";
import type { RecapReady } from "@/features/meetings/types";

import { isAllowedExternalUrl } from "./external-url-policy";

export const tauriPlatform: Platform = {
  kram: {
    refresh: () =>
      invoke<void>("refresh_actions", {
        accent: document.documentElement.dataset.accent ?? "blue",
      }).catch(() => {}),
    save: (owner, body) => invoke("record_kram", { owner, body }),
    onOpen(handler) {
      let active = true;
      async function consume() {
        if (!active) return;
        const mode = await invoke<string | null>("take_kram_capture");
        if (active && mode) handler(mode);
      }
      const subscription = listen("kram-open", consume);
      void subscription.then(consume);
      return () => {
        active = false;
        void subscription.then((stop) => stop());
      };
    },
  },
  permissions:
    isTauri() && navigator.platform.startsWith("Mac")
      ? {
          status: () => invoke("permission_status"),
          action: (kind, request) =>
            invoke("permission_action", { kind, request }),
        }
      : undefined,
  window: {
    subscribeFocus: async (handler) => {
      const window = getCurrentWindow();
      let focusChanged = false;
      const unlisten = await window.onFocusChanged(({ payload }) => {
        focusChanged = true;
        handler(payload);
      });
      try {
        const focused = await window.isFocused();
        if (!focusChanged) handler(focused);
        return unlisten;
      } catch (error) {
        unlisten();
        throw error;
      }
    },
  },
  notifications: {
    connectorSyncFailed: (instanceId, provider) =>
      invoke("notify_connector_sync_failure", { instanceId, provider }),
  },
  meetings: {
    onRecapReady: (onReady) =>
      listen<RecapReady>("meeting-recap-ready", ({ payload }) =>
        onReady(payload),
      ),
    onChanged: (onChange) =>
      listen<string>("meeting-changed", ({ payload }) => onChange(payload)),
    ask: (id, view, question) => invoke("meeting_ask", { id, view, question }),
    speechTools: {
      profiles: (accountId, operation) =>
        invoke("meeting_voice_profiles", { accountId, operation }),
      compare: (accountId, audio, consent, runId) =>
        invoke("meeting_benchmark", { accountId, audio, consent, runId }),
      cancel: (runId) => invoke("meeting_cancel_benchmark", { runId }),
    },
    autoRecording: {
      get: () => invoke("meeting_auto_recording"),
      setupAdapter: (adapter) => invoke("meeting_adapter_setup", { adapter }),
      skipNext: (skipNext) => invoke("meeting_skip_next_call", { skipNext }),
      onSkipConsumed: (onConsumed) =>
        listen("meeting-skip-consumed", onConsumed),
      set: (enabled, sources) =>
        invoke("meeting_set_auto_recording", { enabled, sources }),
    },
    recording: {
      start: (title, cloudTranscription) =>
        invoke("meeting_recording_start", { title, cloudTranscription }),
      stop: () => invoke("meeting_recording_stop"),
      status: () => invoke("meeting_recording_status"),
      modelReady: () => invoke("meeting_model_ready"),
      modelStatus: () => invoke("meeting_model_status"),
      installModel: () => invoke("meeting_model_install"),
      cancelModel: () => invoke("meeting_model_cancel"),
      chooseModel: () => invoke("meeting_model_choose"),
      transcribe: (id) => invoke("meeting_transcribe", { id }),
    },
    list: (offset, limit, search) =>
      invoke("meeting_list", { offset, limit, search }),
    pending: () => invoke("meeting_pending"),
    renameSpeaker: (accountId, id, speaker) =>
      invoke("meeting_rename_speaker", { accountId, id, speaker }),
    rename: (accountId, id, title) =>
      invoke("meeting_rename", { accountId, id, title }),
    get: (id) => invoke("meeting_get", { id }),
    exportText: (id) => invoke("meeting_export_text", { id }),
  },
  cache: {
    read: (key) => invoke<string | null>("cache_read", { key }),
    write: (key, value) => invoke<void>("cache_write", { key, value }),
    clear: () => invoke<void>("cache_clear"),
  },
  browser: {
    openExternal: async (url) => {
      if (!isAllowedExternalUrl(url)) {
        throw new Error("Unsupported external destination");
      }
      await openUrl(url);
    },
  },
  http: {
    request: <T>(req: Parameters<Platform["http"]["request"]>[0]) =>
      invoke<T>("core_http", {
        method: req.method,
        path: req.path,
        query: req.query ? Object.entries(req.query) : null,
        body: req.body ?? null,
        rawBodyBase64: req.rawBodyBase64 ?? null,
        timeoutMs: req.timeoutMs ?? null,
      }),
  },
  live: {
    canvasConnected: () => invoke<boolean>("canvas_activity_connected"),
    subscribe: (handler) => {
      let active = true;
      let unlisten: (() => void) | undefined;
      void listen<string>("vox-live-update", (event) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(event.payload) as LiveEvent;
          if (typeof parsed.type === "string") handler(parsed);
        } catch {
          return;
        }
      }).then((fn) => {
        if (active) unlisten = fn;
        else fn();
      });
      return () => {
        active = false;
        unlisten?.();
      };
    },
  },
};

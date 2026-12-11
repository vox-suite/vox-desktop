import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { LiveEvent, Platform } from "@/platform";

import type { WizStatus } from "./ports";

import { isAllowedExternalUrl } from "./external-url-policy";

export const tauriPlatform: Platform = {
  meetings: {
    onSummaryChanged: (onChange) =>
      listen<string>("meeting-summary-changed", ({ payload }) =>
        onChange(payload),
      ),
    ask: (id, view, question) => invoke("meeting_ask", { id, view, question }),
    autoRecording: {
      get: () => invoke("meeting_auto_recording"),
      set: (enabled) => invoke("meeting_set_auto_recording", { enabled }),
    },
    recording: {
      start: (title) => invoke("meeting_recording_start", { title }),
      stop: () => invoke("meeting_recording_stop"),
      status: () => invoke("meeting_recording_status"),
      modelReady: () => invoke("meeting_model_ready"),
      modelStatus: () => invoke("meeting_model_status"),
      installModel: () => invoke("meeting_model_install"),
      cancelModel: () => invoke("meeting_model_cancel"),
      chooseModel: () => invoke("meeting_model_choose"),
      transcribe: (id) => invoke("meeting_transcribe", { id }),
    },
    list: (offset, limit) => invoke("meeting_list", { offset, limit }),
    get: (id) => invoke("meeting_get", { id }),
    create: (title) => invoke("meeting_create", { title }),
    saveNotes: (id, expectedRevision, notes) =>
      invoke("meeting_save_notes", { id, expectedRevision, notes }),
    remove: (id, expectedRevision) =>
      invoke("meeting_delete", { id, expectedRevision }),
    recover: () => invoke("meeting_recover_interrupted"),
    cleanupAudio: (id) => invoke("meeting_cleanup_audio", { id }),
    analyze: (id, myNames, timezone, force) =>
      invoke("meeting_analyze", { id, myNames, timezone, force }),
    promoteAction: (id, key) => invoke("meeting_promote_action", { id, key }),
    dismissAction: (id, key) => invoke("meeting_dismiss_action", { id, key }),
    importTranscript: (id, expectedRevision) =>
      invoke("meeting_import_transcript", { id, expectedRevision }),
    exportText: (id) => invoke("meeting_export_text", { id }),
  },
  cache: {
    read: (key) => invoke<string | null>("cache_read", { key }),
    write: (key, value) => invoke<void>("cache_write", { key, value }),
    clear: () => invoke<void>("cache_clear"),
  },
  wiz: {
    getStatus: () => invoke("get_wiz_status"),
    connect: (consent, link) =>
      invoke<WizStatus>("connect_wiz", {
        consent,
        link,
      }).then((status) => status.devices),
    refresh: () => invoke("refresh_wiz"),
    control: (deviceId, state) =>
      invoke("control_wiz", {
        deviceId,
        on: state.on ?? null,
        brightness: state.brightness ?? null,
      }),
    disconnect: () => invoke("disconnect_wiz"),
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

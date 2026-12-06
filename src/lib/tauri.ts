import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type AuthState = {
  signed_in: boolean;
  user_id: string | null;
  email: string | null;
  bridge_url: string;
  api_url: string;
  has_phone: boolean;
  requires_phone?: boolean;
  phone_verified: boolean;
  user_name?: string | null;
  avatar_url?: string | null;
};

export type CallStatus = {
  active: boolean;
  state: string;
  mic_level: number;
  is_speaking: boolean;
  is_vox_speaking: boolean;
};

export type DeviceLinkStatus = {
  status: "connected" | "connecting" | "disconnected" | "disabled";
};

export type LocalEvent = {
  id: string;
  timestamp: string;
  kind: "system" | "command" | "output" | "status" | "success" | "error";
  text: string;
};

export type {
  SpanStatus,
  ExecutionType,
  Span,
  SpanQuery,
  NewSpan,
  SpanPatch,
  CollectionKind,
  Collection,
  NewCollection,
} from "@/features/spans/types";

export type LocalModelsStatus = {
  ready: boolean;
  configured: boolean;
  downloading: boolean;
  downloaded_bytes: number;
  total_bytes: number;
  error: string | null;
};

export const api = {
  getAuthState: () => invoke<AuthState>("get_auth_state"),
  signInWithGoogle: () => invoke<AuthState>("sign_in_with_google"),
  signOut: () => invoke<AuthState>("sign_out"),
  linkPhone: (phoneNumber: string) =>
    invoke<AuthState>("link_phone", { phoneNumber }),
  startPhoneVerification: () => invoke<string>("start_phone_verification"),
  confirmPhoneVerification: (code: string) =>
    invoke<AuthState>("confirm_phone_verification", { code }),
  setWindowSize: (width: number, height: number) =>
    invoke("set_window_size", { width, height }),
  centerWindow: () => invoke("center_window"),
  startCall: () => invoke<CallStatus>("start_call"),
  endCall: () => invoke<CallStatus>("end_call"),
  callStatus: () => invoke<CallStatus>("call_status"),
  deviceLinkStatus: () => invoke<DeviceLinkStatus>("get_device_link_status"),
  setRemoteControl: (enabled: boolean) =>
    invoke<boolean>("set_remote_control", { enabled }),
  getLocalEvents: () => invoke<LocalEvent[]>("get_local_events"),
  localModelsStatus: () => invoke<LocalModelsStatus>("local_models_status"),
  downloadLocalModels: () => invoke<void>("download_local_models"),
};

export const windowControls = {
  minimize: () => getCurrentWindow().minimize(),
  toggleFullscreen: async () => {
    const win = getCurrentWindow();
    await win.setFullscreen(!(await win.isFullscreen()));
  },
  close: () => getCurrentWindow().close(),
};

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Eases the native window to a target logical size instead of snapping to it. */
export async function animateWindowSize(
  targetWidth: number,
  targetHeight: number,
  duration = 320,
): Promise<void> {
  const win = getCurrentWindow();
  const factor = await win.scaleFactor();
  const current = (await win.innerSize()).toLogical(factor);
  const fromW = current.width;
  const fromH = current.height;
  if (Math.abs(fromW - targetWidth) < 1 && Math.abs(fromH - targetHeight) < 1) {
    return;
  }

  const start = performance.now();
  await new Promise<void>((resolve) => {
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = easeOutCubic(t);
      void api.setWindowSize(
        fromW + (targetWidth - fromW) * eased,
        fromH + (targetHeight - fromH) * eased,
      );
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

export { errorMessage as invokeErrorMessage } from "@/lib/errors";

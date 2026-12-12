const failures: Record<string, string> = {
  reconnect_required: "Reconnect this account to restore access.",
  history_gap:
    "Spotify’s available history did not reach the previous sync. Some older plays may be missing.",
  rate_limited: "The provider is rate limiting requests. Try again later.",
  provider_unavailable: "This provider is unavailable on Core.",
  paused: "Progress saved. Vox will resume this sync automatically.",
  interrupted:
    "Core couldn’t finish this sync before the attempt expired. Try syncing again.",
  provider_request_failed:
    "The provider request failed at this step. Try again.",
  provider_invalid_response:
    "The provider returned an unexpected response at this step.",
  storage_failed: "Vox couldn’t save data at this step. Try again.",
  sync_failed: "The sync failed. Try again.",
  invalid_input: "Check the file format or connector setup and try again.",
};

export function connectorSyncFailure(code: string) {
  return failures[code] ?? failures.sync_failed;
}

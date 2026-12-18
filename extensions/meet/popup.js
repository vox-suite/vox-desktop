const labels = {
  idle: [
    "Waiting for a meeting",
    "Join a Google Meet call in Chrome to see your mic and the current speaker.",
  ],
  joined: ["In a meeting", "Sharing call details with Vox on this Mac."],
  multiple: [
    "Multiple meetings",
    "Leave the extra calls so Vox can identify the right microphone and speaker.",
  ],
  offline: [
    "Vox unavailable",
    "Open Vox Desktop and check the Google Meet setup in Settings.",
  ],
};
async function refresh() {
  let data;
  try {
    data = await chrome.runtime.sendMessage({ type: "status" });
  } catch {
    // The worker can be unavailable while Chrome updates the extension.
  }
  const state = data?.state ?? "offline";
  document.body.dataset.state = state;
  const [status, hint] = labels[state];
  document.querySelector("#status").textContent = status;
  document.querySelector("#hint").textContent = hint;
  document.querySelector("a").hidden = state !== "idle";
  document.querySelector("dl").hidden = state !== "joined";
  document.querySelector("#mic").textContent =
    data?.muted == null ? "Unknown" : data.muted ? "Muted" : "On";
  document.querySelector("#speaker").textContent = data?.speaker || "—";
  setTimeout(refresh, 750);
}
void refresh();

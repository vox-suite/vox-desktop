let port;
const calls = new Map();
function publish() {
  if (!port && !calls.size) return;
  if (!port) {
    port = chrome.runtime.connectNative("in.callvox.meeting");
    port.onDisconnect.addListener(() => {
      if (chrome.runtime.lastError)
        console.warn(chrome.runtime.lastError.message);
      port = undefined;
    });
  }
  const frame =
    calls.size === 1
      ? [...calls.values()][0].frame
      : { joined: calls.size > 0, muted: null, speaker: null };
  port.postMessage(frame);
  if (!calls.size) {
    port.disconnect();
    port = undefined;
  }
}
chrome.runtime.onMessage.addListener((frame, sender) => {
  if (
    !sender.origin?.startsWith("https://") ||
    typeof frame?.joined !== "boolean" ||
    !(frame.muted === null || typeof frame.muted === "boolean") ||
    !sender.tab
  )
    return;
  const meet = sender.origin === "https://meet.google.com";
  if (
    sender.frameId !== 0 &&
    !/^https:\/\/([a-z0-9-]+\.)*zoom\.(us|com)$/i.test(sender.origin)
  )
    return;
  const id = sender.tab.id + ":" + sender.frameId;
  if (frame.joined) {
    const speaker =
      meet && typeof frame.speaker === "string" ? frame.speaker : null;
    calls.set(id, {
      frame: { joined: true, muted: frame.muted, speaker },
      time: Date.now(),
    });
  } else if (!calls.delete(id)) return;
  publish();
});
chrome.tabs.onRemoved.addListener((tabId) => {
  let changed = false;
  for (const id of calls.keys()) {
    if (id.startsWith(tabId + ":")) changed = calls.delete(id) || changed;
  }
  if (changed) publish();
});
setInterval(() => {
  for (const [id, call] of calls)
    if (Date.now() - call.time > 2200) {
      calls.delete(id);
      publish();
    }
}, 500);

// The live native port and its tab heartbeats are rebuilt by content scripts on worker restart.
// Keep names out of storage and restrict status reads to the bundled popup.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (
    sender.url !== chrome.runtime.getURL("popup.html") ||
    message?.type !== "status"
  )
    return;
  const live = [...calls.values()].filter(
    (call) => Date.now() - call.time <= 2200,
  );
  if (!live.length) respond({ state: "idle" });
  else if (!port) respond({ state: "offline" });
  else if (live.length > 1) respond({ state: "multiple" });
  else {
    const { muted, speaker } = live[0].frame;
    respond({ state: "joined", muted, speaker });
  }
});

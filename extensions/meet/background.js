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
    sender.origin !== "https://meet.google.com" ||
    sender.frameId !== 0 ||
    !sender.tab
  )
    return;
  const id = sender.tab.id;
  if (frame.joined) calls.set(id, { frame, time: Date.now() });
  else calls.delete(id);
  publish();
});
chrome.tabs.onRemoved.addListener((id) => {
  if (calls.delete(id)) publish();
});
setInterval(() => {
  for (const [id, call] of calls)
    if (Date.now() - call.time > 2200) {
      calls.delete(id);
      publish();
    }
}, 500);

// The live native port and its tab heartbeats are rebuilt by meet.js on worker restart.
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

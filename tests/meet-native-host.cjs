// Test the packaged Chrome service worker against the actual Rust IPC entrypoint.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const os = require("node:os");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "vox-native-test-"));
const bundle = process.argv[2] || "target/debug/bundle/macos/Vox.app";
const root = process.argv[3] || path.join(bundle, "Contents/Resources/_up_/extensions/meet");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
);
const id = require("node:crypto")
  .createHash("sha256")
  .update(Buffer.from(manifest.key, "base64"))
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16)));
const state = path.join(
  home,
  "Library/Application Support/com.voxagent.desktop/call-state/meet",
);
let proc, removed;
const listeners = [];
function message(frame, sender) {
  let response;
  for (const listener of listeners)
    listener(frame, sender, (value) => { response = value; });
  return response;
}
const chrome = {
  runtime: {
    getURL: (file) => "chrome-extension://" + id + "/" + file,
    onMessage: { addListener: (fn) => listeners.push(fn) },
    connectNative: (name) => {
      assert.equal(name, "in.callvox.meeting");
      proc = spawn(
        path.join(bundle, "Contents/MacOS/vox-desktop"),
        ["chrome-extension://" + id + "/"],
        { env: { ...process.env, HOME: home } },
      );
      return {
        postMessage: (obj) => {
          const body = Buffer.from(JSON.stringify(obj));
          const len = Buffer.alloc(4);
          len.writeUInt32LE(body.length);
          proc.stdin.write(Buffer.concat([len, body]));
        },
        onDisconnect: { addListener() {} },
        disconnect: () => proc.stdin.end(),
      };
    },
  },
  tabs: { onRemoved: { addListener: (fn) => (removed = fn) } },
};
async function check(expected) {
  for (let i = 0; i < 100; i++) {
    if (
      fs.existsSync(state) &&
      JSON.stringify(JSON.parse(fs.readFileSync(state))) ===
        JSON.stringify(expected)
    )
      return;
    await wait(40);
  }
  assert.fail("Expected native state missing");
}
(async () => {
  vm.runInNewContext(
    fs.readFileSync(
      path.join(root, manifest.background.service_worker),
      "utf8",
    ),
    { chrome, setInterval() {} },
  );
  const sender = {
    origin: "https://meet.google.com",
    frameId: 0,
    tab: { id: 1 },
  };
  const frame = { joined: true, muted: false, speaker: "Priya" };
  message(frame, { ...sender, origin: "http://example.org" });
  assert(!proc);
  message(frame, sender);
  await check(frame);
  const popup = { url: chrome.runtime.getURL("popup.html") };
  assert.equal(message({type: "status"}, popup).speaker, "Priya");
  message({ ...frame, muted: true }, sender);
  await check({ ...frame, muted: true });
  message(frame, { ...sender, tab: { id: 2 } });
  await check({ joined: true, muted: null, speaker: null });
  removed(2);
  await check({ ...frame, muted: true });
  const zoom = { origin: "https://app.zoom.us", frameId: 4, tab: {id: 2} };
  message({ ...frame, speaker: null }, zoom);
  await check({ joined: true, muted: null, speaker: null });
  removed(1);
  await check({ ...frame, speaker: null });
  message({ ...frame, muted: true, speaker: null }, zoom);
  await check({ joined: true, muted: true, speaker: null });
  const exited = once(proc, "exit");
  removed(2);
  assert.equal((await exited)[0], 0);
  assert(!fs.existsSync(state));
  console.log("PASS native host, scope, mute, competing Meet and Zoom tabs and cleanup");
})()
  .finally(() => {
    proc?.kill();
    fs.rmSync(home, { recursive: true, force: true });
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });

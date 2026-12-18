// Isolated content script. Only the browser's existing permission is queried.
// Never request or capture audio, or read participant lists on arbitrary sites.
(() => {
  const zoom =
    /(^|\.)zoom\.(us|com)$/i.test(location.hostname) &&
    /^\/(wc(?:\/|$)|webclient(?:-meeting)?(?:\/|$))/.test(location.pathname);
  if (!zoom && window !== window.top) return;

  const buttons = 'button,[role="button"]';
  const controls = [
    "button[aria-label]",
    '[role="button"][aria-label]',
    "button[title]",
    '[role="button"][title]',
    '[data-tid="call-hangup"]',
    '[data-tid="call-mute"]',
  ];
  if (zoom)
    controls.push(
      ".join-audio-container__btn",
      ".footer__leave-btn-container",
      ".footer__leave-btn",
      ".footer-button__button",
    );
  const selector = controls.join(",");
  const hangup =
    /^(?:leave (?:the )?(?:call|meeting|conference|room)|hang up|end (?:the )?(?:call|meeting)|disconnect from (?:call|meeting))(?:$|\s*\()/i;
  const mic =
    /^(mute|unmute|turn on|turn off|enable|disable) (?:my |your |the )?(?:microphone|mic|audio)(?:$|\s*\(|,|\s+ctrl\b)/i;
  let joined = false,
    lastMute,
    lastSent = 0,
    pending = false,
    timer;
  function send(active, muted) {
    if (!chrome.runtime.id) return;
    if (!active && !joined) return;
    if (joined === active && lastMute === muted && Date.now() - lastSent < 400)
      return;
    joined = active;
    lastMute = muted;
    lastSent = Date.now();
    chrome.runtime
      .sendMessage({ joined, muted, speaker: null })
      .catch(() => {});
  }
  function sample() {
    pending = false;
    if (!timer) return;
    let leave = false;
    const states = new Set();
    for (const el of document.querySelectorAll(selector)) {
      if (el.closest('[hidden],[aria-hidden="true"]')) continue;
      if (!zoom && !el.getClientRects().length) continue;
      const label = (el.getAttribute("aria-label") || el.title || "").trim();
      const inZoomBar =
        zoom &&
        el.matches(
          ".join-audio-container__btn,.footer-button__button,.footer__leave-btn,.footer__leave-btn-container",
        );
      if (
        hangup.test(label) ||
        el.dataset.tid === "call-hangup" ||
        (zoom && /^(leave|end)$/i.test(label)) ||
        (inZoomBar &&
          (el.matches(".footer__leave-btn-container,.footer__leave-btn") ||
            /^(leave|end)$/i.test(label)))
      ) {
        leave = true;
        continue;
      }
      if (
        el.matches(
          ':disabled,[aria-disabled="true"],.join-audio-container--disabled',
        )
      )
        continue;
      // Do not interpret a participant's Mute button or a media player as the local mic.
      if (
        el.closest(
          '[data-participant-id],[role="listitem"],[role="menu"],[role="row"]',
        )
      )
        continue;
      const short =
        inZoomBar ||
        el.dataset.tid === "call-mute" ||
        el.closest(
          '[role="toolbar"][aria-label*="call" i],[role="toolbar"][aria-label*="meeting" i]',
        );
      const action =
        label.match(mic)?.[1] ||
        (short &&
          (label || el.textContent.trim()).match(
            /^(mute|unmute)(?:$|\s*\()/i,
          )?.[1]);
      if (!action) continue;
      if (!inZoomBar && !el.matches(buttons)) continue;
      states.add(/^(unmute|turn on|enable)$/i.test(action));
    }
    send(
      leave && (zoom || states.size > 0 || joined),
      states.size === 1 ? [...states][0] : null,
    );
  }
  const observer = new MutationObserver(() => {
    if (!pending && joined) {
      pending = true;
      setTimeout(sample, 30);
    }
  });
  function enable(active) {
    if (!active) {
      clearInterval(timer);
      timer = undefined;
      observer.disconnect();
      send(false, null);
    } else if (!timer) {
      timer = setInterval(sample, 500);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          "aria-label",
          "title",
          "disabled",
          "aria-disabled",
          "hidden",
          "aria-hidden",
        ],
      });
      sample();
    }
  }
  let permission;
  const refresh = () => enable(zoom || permission?.state === "granted");
  window.addEventListener("pagehide", () => enable(false));
  window.addEventListener("pageshow", refresh);
  if (zoom) refresh();
  else
    navigator.permissions
      .query({ name: "microphone" })
      .then((result) => {
        permission = result;
        result.onchange = refresh;
        refresh();
      })
      .catch(() => {});
})();

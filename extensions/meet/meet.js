// Only call controls and active speaker labels leave the tab.
(() => {
  let previous = "",
    lastSent = 0,
    scheduled = false;
  function sample() {
    scheduled = false;
    const leave = document.querySelector(
      '[aria-label="Leave call" i], [data-tooltip="Leave call" i], [aria-label="Leave meeting" i]',
    );
    let muted = null;
    const mic = document.querySelector(
      'button[aria-label*="microphone" i][data-is-muted], [role="button"][aria-label*="microphone" i][data-is-muted], button[aria-label^="Turn on microphone" i], button[aria-label^="Turn off microphone" i],button[aria-label^="Unmute microphone" i],button[aria-label^="Mute microphone" i]',
    );
    if (mic) {
      const state = mic.getAttribute("data-is-muted");
      const label = mic.getAttribute("aria-label") || "";
      if (state === "true" || state === "false") muted = state === "true";
      else if (/^(turn on|unmute) microphone/i.test(label)) muted = true;
      else if (/^(turn off|mute) microphone/i.test(label)) muted = false;
    }
    const names = new Set();
    if (leave) {
      // Prefer explicit activity over Meet's version-dependent tile classes.
      // A stale visual ring must not override a current speaking announcement.
      const explicit = document.querySelectorAll(
        '[data-is-speaking="true"],[data-speaking="true"],[aria-label$=" is speaking" i],[aria-label^="Speaking: " i]',
      );
      const active = explicit.length
        ? explicit
        : document.querySelectorAll(
            "[data-participant-id] .IisKdb, [data-participant-id] .v5h6Xc, [data-participant-id].v5h6Xc",
          );
      for (const el of active) {
        const tile = el.closest("[data-participant-id]");
        if (tile?.closest('[aria-hidden="true"],[hidden]')) continue;
        const label = el.getAttribute("aria-label") || "";
        const name = (
          label.match(/^(.+) is speaking$/i)?.[1] ||
          label.match(/^Speaking: (.+)$/i)?.[1] ||
          tile
            ?.querySelector("[data-self-name]")
            ?.getAttribute("data-self-name") ||
          tile?.querySelector(".zWGUib,.XEazBc,.dwSJ2e,.notranslate")?.textContent ||
          ""
        ).trim();
        if (name && !/^(you|me)$|\(you\)$|presenting/i.test(name))
          names.add(name.normalize("NFKC").replace(/\s+/g, " ").slice(0, 96));
      }
    }
    const frame = {
      joined: !!leave,
      muted,
      speaker: names.size === 1 ? [...names][0] : null,
    };
    const encoded = JSON.stringify(frame);
    if (encoded === previous && (!leave || Date.now() - lastSent < 500)) return;
    previous = encoded;
    lastSent = Date.now();
    if (chrome.runtime.id) chrome.runtime.sendMessage(frame).catch(() => {});
  }
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      setTimeout(sample, 40);
    }
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "aria-label",
      "data-is-muted",
      "data-is-speaking",
      "data-speaking",
      "class",
    ],
  });
  setInterval(sample, 500);
  sample();
})();

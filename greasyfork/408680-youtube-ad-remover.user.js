// ==UserScript==
// @name         YouTube Ad Remover
// @namespace    http://tampermonkey.net/
// @version      1.7
// @description  Skip and remove YouTube ads without click
// @author       eggplants
// @homepage     https://github.com/eggplants
// @match        https://*.youtube.com/*
// @grant        none
// @run-at       document-start
// @license      MIT
// ==/UserScript==

(function () {
  "use strict";

  function clickButton(selector) {
    const elm = document.querySelector(selector);
    if (elm) {
      elm.click();
    }
  }

  function addStyleHide(cssSelector) {
    const D = document;
    const newNode = D.createElement("style");
    newNode.textContent = cssSelector + "{display:none !important;}";
    const targ =
      D.getElementsByTagName("head")[0] || D.body || D.documentElement;
    if (targ) {
      targ.append(newNode);
    } else {
      D.addEventListener("DOMContentLoaded", () => D.head.append(newNode), {
        once: true,
      });
    }
  }

  // YouTube ignores untrusted (script-generated) clicks on the skip button,
  // so jump the ad video to its end instead.
  function seekAdToEnd() {
    const video = document.querySelector(
      ".html5-video-player.ad-showing video",
    );
    if (!video) {
      return;
    }
    const d = video.duration;
    if (Number.isFinite(d) && d > 0 && video.currentTime < d) {
      video.currentTime = d;
    }
  }

  // Shorts ads arrive as entries of reel_watch_sequence responses marked with
  // `adClientParams.isAd`; drop them so they never enter the feed.
  function isShortsAdEntry(entry) {
    const ep = entry && entry.command && entry.command.reelWatchEndpoint;
    return !!(ep && ep.adClientParams && ep.adClientParams.isAd);
  }

  // Returns true if any ad entry was removed.
  function dropShortsAdEntries(json) {
    if (
      !json ||
      !Array.isArray(json.entries) ||
      !json.entries.some(isShortsAdEntry)
    ) {
      return false;
    }
    json.entries = json.entries.filter((e) => !isShortsAdEntry(e));
    return true;
  }

  // A direct load of /shorts embeds the first batch in the page as
  // `var ytInitialReelWatchSequenceResponse = '<JSON>'`, which YouTube later
  // replaces with the parsed object: filter it on every assignment.
  function filterInitialShortsSequence() {
    let value;
    try {
      Object.defineProperty(window, "ytInitialReelWatchSequenceResponse", {
        configurable: true,
        enumerable: true,
        get() {
          return value;
        },
        set(v) {
          value = v;
          try {
            if (typeof v === "string") {
              const json = JSON.parse(v);
              if (dropShortsAdEntries(json)) {
                value = JSON.stringify(json);
              }
            } else {
              dropShortsAdEntries(v);
            }
          } catch {
            // keep the original value
          }
        },
      });
    } catch {
      // the page already declared it (the script ran too late)
    }
  }

  // Later batches are fetched as the user scrolls.
  function filterShortsSequence() {
    const origFetch = window.fetch;
    window.fetch = async function (input, init) {
      const res = await origFetch.call(this, input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (!url.includes("/youtubei/v1/reel/reel_watch_sequence")) {
        return res;
      }
      try {
        const json = await res.clone().json();
        if (!dropShortsAdEntries(json)) {
          return res;
        }
        const filtered = new Response(JSON.stringify(json), {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
        Object.defineProperty(filtered, "url", { value: res.url });
        return filtered;
      } catch {
        return res;
      }
    };
  }

  // Fallback for a Shorts ad that slipped through the filter. It is a looping
  // video whose player gets `ad-created` (not `ad-showing`), so seeking cannot
  // end it: move to the neighboring short in the direction the user was
  // scrolling instead.
  let curReelId = -1;
  let prevReelId = -1;
  let lastShortsSkip = 0;

  function skipShortsAd() {
    if (!location.pathname.startsWith("/shorts/")) {
      return;
    }
    const player = document.querySelector("#shorts-player");
    const reel = player && player.closest(".reel-video-in-sequence-new");
    if (!reel) {
      return;
    }
    const id = Number(reel.id);
    if (id !== curReelId) {
      prevReelId = curReelId;
      curReelId = id;
    }
    if (!player.classList.contains("ad-created")) {
      return;
    }
    const now = Date.now();
    if (now - lastShortsSkip < 1000) {
      return;
    }
    const dirs = id < prevReelId ? ["up", "down"] : ["down", "up"];
    for (const dir of dirs) {
      const btn = document.querySelector(
        "#navigation-button-" + dir + ":not([aria-hidden]) button",
      );
      if (btn) {
        lastShortsSkip = now;
        btn.click();
        return;
      }
    }
  }

  function tick() {
    seekAdToEnd();
    skipShortsAd();
    clickButton(".ytp-skip-ad-button");
    clickButton(".ytp-ad-skip-button-modern");
    clickButton(".ytp-ad-skip-button");
  }

  // main

  filterInitialShortsSequence();
  filterShortsSequence();

  const hideSelectors = [
    "#masthead-ad",
    "#player-ads",
    ".ytp-ad-image-overlay",
    ".ytp-ad-overlay-container",
    ".ytp-ad-message-container",
    ".ytp-ad-player-overlay-flyout-cta",
    ".ytp-paid-content-overlay",
    "ytd-ad-slot-renderer",
    "ytd-banner-promo-renderer",
    "ytd-companion-slot-renderer",
    "ytd-display-ad-renderer",
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
    "ytd-in-feed-ad-layout-renderer",
    "ytd-promoted-sparkles-web-renderer",
    "ytd-rich-item-renderer:has(ytd-ad-slot-renderer)",
    "ytd-video-masthead-ad-v3-renderer",
    "ytm-promoted-sparkles-web-renderer",
  ];

  for (let i = 0; i < hideSelectors.length; i++) {
    addStyleHide(hideSelectors[i]);
  }

  setInterval(tick, 100);
})();

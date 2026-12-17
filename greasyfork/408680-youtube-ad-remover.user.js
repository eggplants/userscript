// ==UserScript==
// @name         YouTube Ad Remover
// @namespace    http://tampermonkey.net/
// @version      1.6
// @description  Skip and remove YouTube ads without click
// @author       eggplants
// @homepage     https://github.com/eggplants
// @match        https://*.youtube.com/*
// @grant        none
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
    targ.append(newNode);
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

  // A Shorts ad is a looping video whose player gets `ad-created` (not
  // `ad-showing`), so seeking cannot end it: move to the neighboring short in
  // the direction the user was scrolling instead.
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

// ==UserScript==
// @name         Notion Paste URLs as Mentions
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Turn every URL into a mention when several URLs are pasted into Notion at once
// @author       eggplants
// @homepage     https://github.com/eggplants
// @match        https://www.notion.so/*
// @match        https://app.notion.com/*
// @grant        none
// @run-at       document-start
// @license      MIT
// ==/UserScript==

// Notion turns a pasted URL into a mention (or a link preview), but a paste of
// several URLs only gives plain links. Paste them one by one instead: choose
// "Mention" in the "Paste as" menu for each URL and start a new block between
// them, as if they were pasted by hand

(function () {
  "use strict";

  const LOG_PREFIX = "[Notion Paste URLs as Mentions]";
  // Entry of the "Paste as" menu, in the UI languages this script knows
  const MENTION_LABEL = /^(?:メンション|Mention)$/;
  // Blocks that hold inline text, where a mention can live. This leaves out
  // the page title, code blocks and table cells
  const TEXT_BLOCK =
    /\bnotion-(?:text|bulleted_list|numbered_list|to_do|toggle|quote|callout|header|sub_header|sub_sub_header)-block\b/;
  const MENU_TIMEOUT = 1500;
  const BLOCK_TIMEOUT = 2000;

  let busy = false;

  const waitFor = (get, timeout) =>
    new Promise((resolve) => {
      const deadline = Date.now() + timeout;
      const poll = () => {
        const value = get();
        if (value || Date.now() >= deadline) {
          resolve(value || null);
        } else {
          setTimeout(poll, 50);
        }
      };
      poll();
    });

  // Notion keeps focus on one editable container for the whole page, so the
  // caret (not document.activeElement) tells which block is being edited
  const caretBlock = () => {
    const sel = getSelection();
    const node = sel?.anchorNode;
    const element =
      node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    if (
      !sel?.isCollapsed ||
      !element?.closest("[data-content-editable-leaf]")
    ) {
      return null;
    }
    return element.closest("[data-block-id]");
  };

  const isTextBlock = (block) =>
    block !== null && TEXT_BLOCK.test(block.className);

  // Every whitespace-separated token must be a URL, otherwise it is ordinary
  // text that Notion should handle itself
  const urlsOf = (text) => {
    const tokens = text.trim().split(/\s+/);
    return tokens.every((token) => /^https?:\/\/\S+$/.test(token))
      ? tokens
      : [];
  };

  const dispatchPaste = (text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    (document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  };

  const pressEnter = () => {
    const init = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(new KeyboardEvent("keydown", init));
    target.dispatchEvent(new KeyboardEvent("keyup", init));
  };

  const click = (element) => {
    const rect = element.getBoundingClientRect();
    const init = {
      bubbles: true,
      cancelable: true,
      view: window,
      button: 0,
      clientX: rect.x + rect.width / 2,
      clientY: rect.y + rect.height / 2,
    };
    for (const type of [
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "click",
    ]) {
      const EventClass = type.startsWith("pointer") ? PointerEvent : MouseEvent;
      element.dispatchEvent(new EventClass(type, init));
    }
  };

  const findMentionItem = () =>
    [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
      MENTION_LABEL.test(item.textContent.trim()),
    );

  // A paste into an empty paragraph offers a block preview first, and a paste
  // into a list item applies the mention already, so click the entry either way
  const pasteAsMention = async (url) => {
    dispatchPaste(url);
    const item = await waitFor(findMentionItem, MENU_TIMEOUT);
    if (item) {
      click(item);
      await waitFor(() => !findMentionItem(), MENU_TIMEOUT);
    }
  };

  const startNewBlock = async () => {
    const before = caretBlock();
    pressEnter();
    await waitFor(() => {
      const block = caretBlock();
      return block !== null && block !== before;
    }, BLOCK_TIMEOUT);
  };

  const pasteAll = (urls) =>
    urls.reduce(
      (chain, url, i) =>
        chain
          .then(() => pasteAsMention(url))
          .then(() => (i < urls.length - 1 ? startNewBlock() : undefined)),
      Promise.resolve(),
    );

  // Capture phase on window, so that this runs before Notion's own handler.
  // The events dispatched above are not trusted and fall through to Notion
  window.addEventListener(
    "paste",
    (event) => {
      const data = event.clipboardData;
      if (busy || !event.isTrusted || !data) return;
      // Copied blocks keep their structure when pasted inside Notion
      if (
        data.types.some(
          (type) => type === "Files" || type.startsWith("text/_notion"),
        )
      ) {
        return;
      }
      const urls = urlsOf(data.getData("text/plain"));
      if (urls.length < 2 || !isTextBlock(caretBlock())) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      busy = true;
      pasteAll(urls)
        .catch((e) => console.error(LOG_PREFIX, e))
        .finally(() => {
          busy = false;
        });
    },
    true,
  );
})();

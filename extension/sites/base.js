/*
 * Prompt Token Optimizer - site adapter framework.
 *
 * An adapter describes one chat website:
 *
 *   {
 *     id: "chatgpt",
 *     hosts: ["chatgpt.com"],            // matches host and its subdomains
 *     composerSelectors: ["#prompt-textarea", ...],   // best guess first
 *     sendSelectors: ["button[data-testid='send-button']", ...],
 *     // Optional overrides (each receives the same arguments as the
 *     // PTOSites function of the same name):
 *     findComposer(), read(el), write(el, text), findSendButton(composer)
 *   }
 *
 * To support a new site, add a file in extension/sites/ that calls
 * PTOSites.register({...}) and list it in manifest.json.
 */
(function (root) {
  "use strict";

  const adapters = [];

  // ------------------------------------------------------------------
  // Registry
  // ------------------------------------------------------------------

  function register(adapter) {
    adapters.push(adapter);
  }

  function hostMatches(adapter, hostname) {
    return adapter.hosts.some((h) => hostname === h || hostname.endsWith("." + h));
  }

  function forHost(hostname) {
    return adapters.find((a) => hostMatches(a, hostname)) || null;
  }

  function current() {
    return forHost(location.hostname);
  }

  // ------------------------------------------------------------------
  // Element helpers
  // ------------------------------------------------------------------

  function isTextField(el) {
    return (
      !!el &&
      (el.tagName === "TEXTAREA" ||
        (el.tagName === "INPUT" && /^(text|search)$/i.test(el.type || "text")))
    );
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return (
      rect.width > 150 &&
      rect.height > 30 &&
      rect.bottom > 0 &&
      rect.top < window.innerHeight &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0"
    );
  }

  // A selector may hit a wrapper (e.g. <rich-textarea>); go down to the part
  // the user actually types in.
  function resolveEditable(el) {
    if (isTextField(el) || el.isContentEditable) return el;
    return el.querySelector('[contenteditable="true"], textarea') || null;
  }

  function largest(elements) {
    return elements.sort((a, b) => {
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return br.width * br.height - ar.width * ar.height;
    })[0];
  }

  // Selectors are tried in priority order; the first one that yields a
  // visible editable element wins.
  function queryComposer(selectors) {
    for (const selector of selectors) {
      let found;
      try {
        found = [...document.querySelectorAll(selector)];
      } catch (_) {
        continue; // bad selector should never break the page
      }
      const editable = found
        .map(resolveEditable)
        .filter((el) => el && isVisible(el));
      if (editable.length) return largest(editable);
    }
    return null;
  }

  // Selectors that fit any chat site; used after the site's own selectors.
  const GENERIC_COMPOSER_SELECTORS = [
    '[contenteditable="true"][role="textbox"]',
    "textarea",
  ];

  function findComposer(adapter) {
    const a = adapter || current();
    if (!a) return null;
    if (typeof a.findComposer === "function") {
      const custom = a.findComposer();
      if (custom) return custom;
    }
    return queryComposer([...(a.composerSelectors || []), ...GENERIC_COMPOSER_SELECTORS]);
  }

  function findSendButton(adapter, composer) {
    const a = adapter || current();
    if (!a) return null;
    if (typeof a.findSendButton === "function") return a.findSendButton(composer);
    for (const selector of a.sendSelectors || []) {
      let button;
      try {
        button = document.querySelector(selector);
      } catch (_) {
        continue;
      }
      if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") {
        return button;
      }
    }
    return null;
  }

  // Is `target` (or something inside it) the site's send button?
  function matchSendButton(adapter, target) {
    const a = adapter || current();
    if (!a || !target || typeof target.closest !== "function") return null;
    for (const selector of a.sendSelectors || []) {
      try {
        const match = target.closest(selector);
        if (match) return match;
      } catch (_) {
        /* ignore a bad selector */
      }
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  const BLOCK_TAGS = /^(P|DIV|LI|PRE|H[1-6]|BLOCKQUOTE|UL|OL)$/;

  function inlineText(node) {
    let out = "";
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += child.data;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === "BR") {
          // A <br> that only keeps an empty line open is not a newline.
          const placeholder =
            child.classList.contains("ProseMirror-trailingBreak") ||
            child === node.lastChild;
          out += placeholder ? "" : "\n";
        } else {
          out += inlineText(child);
        }
      }
    }
    return out;
  }

  // Rich editors keep one block element per line. innerText doubles the line
  // breaks between paragraphs, so read the blocks ourselves.
  function readEditable(el) {
    const children = [...el.children];
    let text;

    if (!children.length) {
      text = inlineText(el);
    } else if (children.every((c) => BLOCK_TAGS.test(c.tagName))) {
      text = children
        .map((c) => (/^(UL|OL)$/.test(c.tagName) ? c.innerText : inlineText(c)))
        .join("\n");
    } else {
      text = el.innerText || "";
    }

    return text.replace(/​/g, "");
  }

  function read(el) {
    if (!el) return "";
    if (isTextField(el)) return el.value || "";
    return readEditable(el);
  }

  // ------------------------------------------------------------------
  // Writing
  // ------------------------------------------------------------------

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Same non-empty lines in the same order (ignores blank-line and spacing
  // differences between editors).
  const lines = (s) =>
    String(s)
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");

  const sameText = (a, b) => lines(a) === lines(b);

  function selectAll(el) {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function writeTextField(el, text) {
    el.focus();
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, text);
    else el.value = text;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Strategy 1: simulate a paste. Editors such as ProseMirror (ChatGPT,
  // Claude) and Quill (Gemini) handle paste themselves, keep undo history
  // and turn newlines into proper paragraphs.
  function viaPaste(el, text) {
    selectAll(el);
    const data = new DataTransfer();
    data.setData("text/plain", text);
    el.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
    );
  }

  // Strategy 2: the browser's own text insertion.
  function viaInsertText(el, text) {
    selectAll(el);
    document.execCommand("insertText", false, text);
  }

  // Strategy 3: rebuild the paragraphs ourselves (last resort).
  function viaDirect(el, text) {
    selectAll(el);
    const paragraphs = text.split("\n").map((line) => {
      const p = document.createElement("p");
      if (line) p.textContent = line;
      else p.appendChild(document.createElement("br"));
      return p;
    });
    el.replaceChildren(...paragraphs);
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
    );
  }

  const STRATEGIES = [
    ["paste", viaPaste],
    ["insertText", viaInsertText],
    ["direct", viaDirect],
  ];

  /*
   * Replace the composer's text. Resolves to { ok, method }.
   * ok is only true when the text was read back from the editor and matches,
   * so callers can fall back (e.g. copy to clipboard) when it did not stick.
   */
  async function write(el, text) {
    if (!el) return { ok: false, method: "none" };

    if (isTextField(el)) {
      writeTextField(el, text);
      return { ok: sameText(read(el), text), method: "value" };
    }

    for (const [method, strategy] of STRATEGIES) {
      try {
        strategy(el, text);
      } catch (_) {
        continue;
      }
      await wait(40);
      if (sameText(read(el), text)) return { ok: true, method };
    }

    return { ok: false, method: "none" };
  }

  root.PTOSites = {
    register,
    forHost,
    current,
    findComposer,
    findSendButton,
    matchSendButton,
    read,
    write,
    // exposed for tests
    _lines: lines,
  };
})(typeof self !== "undefined" ? self : this);

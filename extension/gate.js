/*
 * Prompt Token Optimizer - "shorten before sending?" gate.
 *
 * When the user tries to send a long prompt (Enter or the send button), the
 * send is held back and a small window offers: Optimize / Send original /
 * Edit. Short prompts are never interrupted.
 *
 * Safety rules:
 *  - Anything that goes wrong lets the send through; the user is never stuck.
 *  - Every state of the window has "Send original" and "Edit".
 *  - Our own re-send is let through by the `bypass` flag (no loops).
 */
(() => {
  "use strict";

  const adapter = PTOSites.current();
  if (!adapter) return;

  // Read from the shared settings; the popup and settings page write them.
  let cfg = { enabled: false, minTokens: 100, siteOn: false };

  const applySettings = (s) => {
    cfg = {
      enabled: s.interceptEnabled,
      minTokens: s.interceptMinTokens,
      siteOn: PTOSettings.siteEnabled(s, adapter.id),
    };
  };

  PTOSettings.load().then(applySettings);
  PTOSettings.onChange(applySettings);

  let gate = null; // the open window, or null
  let bypass = false; // true while we re-send on the user's behalf
  let requestId = 0; // identifies the optimization the window is waiting for

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ------------------------------------------------------------------
  // Messaging and stats
  // ------------------------------------------------------------------

  function optimize(prompt) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: "OPTIMIZE_PROMPT", prompt }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else if (!response || !response.ok) {
            reject(new Error((response && response.error) || "Optimization failed"));
          } else {
            resolve(response.data);
          }
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  // ------------------------------------------------------------------
  // Small DOM helper (text is always set with textContent, never as HTML)
  // ------------------------------------------------------------------

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (key === "class") el.className = value;
      else if (key === "onclick") el.addEventListener("click", value);
      else el.setAttribute(key, value);
    }
    for (const child of children) {
      if (child == null) continue;
      el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  // ------------------------------------------------------------------
  // Sending
  // ------------------------------------------------------------------

  function pressEnter(target) {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      })
    );
  }

  // Send whatever is in the chat box now, without being caught by the gate.
  async function sendNow() {
    bypass = true;
    try {
      const composer = PTOSites.findComposer(adapter);
      const before = composer ? PTOSites.read(composer).trim() : "";

      // The site's send button can take a moment to become active.
      let button = null;
      for (let i = 0; i < 40 && !button; i++) {
        button = PTOSites.findSendButton(adapter, composer);
        if (!button) await sleep(50);
      }

      if (button) button.click();
      else if (composer) pressEnter(composer);

      await sleep(1200);

      // Normally the chat box empties after a send. If it still holds our
      // text, the site did not react; hand control back to the user.
      const after = composer ? PTOSites.read(composer).trim() : "";
      if (composer && after && after === before) {
        composer.focus();
        PTOUI.toast("Your prompt is ready in the chat box. Press Enter to send it.");
      }
    } catch (error) {
      PTOUI.toast("Could not send automatically. Your prompt is in the chat box.");
    } finally {
      bypass = false;
    }
  }

  // ------------------------------------------------------------------
  // The window
  // ------------------------------------------------------------------

  function closeGate() {
    requestId++; // ignore any optimization still running
    gate?.remove();
    gate = null;
  }

  function editPrompt() {
    closeGate();
    PTOSites.findComposer(adapter)?.focus();
  }

  async function sendOriginal() {
    closeGate();
    await sendNow();
  }

  async function sendOptimized(result, view) {
    const composer = PTOSites.findComposer(adapter);
    const written = composer ? await PTOSites.write(composer, result.optimized) : { ok: false };

    if (!written.ok) {
      // The editor refused the text: put it on the clipboard instead.
      let message = "Could not insert the shorter prompt.";
      try {
        await navigator.clipboard.writeText(result.optimized);
        message += " It is copied: press Ctrl+V in the chat box, then send.";
      } catch (_) {
        message += " Use Edit and try again.";
      }
      view.note.textContent = message;
      return;
    }

    PTOSettings.recordUse(result.originalTokens, result.optimizedTokens);
    closeGate();
    await sendNow();
  }

  function renderDiff(original, optimized) {
    const box = h("div", { class: "pg-diff" });
    const ops = PTODiff.diff(original, optimized);

    if (!ops) {
      box.textContent = optimized; // too large to compare word by word
      return box;
    }

    for (const op of ops) {
      if (op.type === "same") box.append(document.createTextNode(op.text));
      else box.append(h("span", { class: op.type === "del" ? "pg-del" : "pg-add" }, op.text));
    }
    return box;
  }

  function engineLine(result) {
    if (result.warning) {
      return `Engine: Ollama (${result.model}) · ⚠ ${result.warning}`;
    }
    const engine = result.engine === "ollama" ? `Ollama (${result.model})` : "Rule-based";
    const quiet = ["too_short", "no_model_gain", "rules_shorter"];
    const note =
      result.fallback && !quiet.includes(result.fallback.code)
        ? ` · ⚠ ${result.fallback.message} Used rule-based result instead.`
        : "";
    return `Engine: ${engine}${note}`;
  }

  function openGate(text) {
    const tokens = PTORules.estimateTokens(text);

    const note = h("p", { class: "pg-note" });
    const body = h("div", { class: "pg-body" });
    const actions = h("div", { class: "pg-actions" });
    const title = h("h2", {}, "Shorten before sending?");

    const card = h("div", { class: "pg-card", role: "dialog", "aria-modal": "true" }, title, body, note, actions);
    gate = h("div", { id: "pg-gate" }, h("div", { class: "pg-backdrop", onclick: editPrompt }), card);
    document.body.appendChild(gate);

    const view = { note };
    const button = (label, onclick, primary) =>
      h("button", { type: "button", class: primary ? "pg-btn pg-primary" : "pg-btn", onclick }, label);

    const setActions = (...buttons) => {
      actions.replaceChildren(...buttons);
      (buttons.find((b) => b.classList.contains("pg-primary")) || buttons[0])?.focus();
    };

    // Stage 1: ask
    const showAsk = () => {
      title.textContent = "Shorten before sending?";
      body.replaceChildren(
        h("p", {}, `Your prompt is about ${tokens.toLocaleString()} tokens. Shortening it can save tokens and cost.`)
      );
      note.textContent = "";
      setActions(
        button("Optimize", startOptimize, true),
        button("Send original", sendOriginal),
        button("Edit", editPrompt)
      );
    };

    // Stage 2: working
    const startOptimize = async () => {
      const mine = ++requestId;
      title.textContent = "Optimizing…";
      body.replaceChildren(h("p", {}, "This can take up to 30 seconds with a local model."));
      note.textContent = "";
      setActions(button("Send original", sendOriginal), button("Edit", editPrompt));

      try {
        const result = await optimize(text);
        if (mine !== requestId || !gate) return; // user already moved on
        showResult(result);
      } catch (error) {
        if (mine !== requestId || !gate) return;
        title.textContent = "Could not optimize";
        body.replaceChildren(h("p", {}, PTOUI.friendlyError(error)));
        setActions(button("Send original", sendOriginal, true), button("Edit", editPrompt));
      }
    };

    // Stage 3: result
    const showResult = (result) => {
      if (!result.changed) {
        title.textContent = "Nothing safe to shorten";
        body.replaceChildren(
          h("p", {}, "No changes were found that keep your meaning intact."),
          h("p", { class: "pg-meta" }, engineLine(result))
        );
        setActions(
          button("Send original", sendOriginal, true),
          button("Edit", editPrompt),
          ...reviewButton(result)
        );
        return;
      }

      const saved = result.originalTokens - result.optimizedTokens;
      title.textContent = "Shortened prompt";
      body.replaceChildren(
        h(
          "p",
          { class: "pg-stats" },
          `${result.originalTokens.toLocaleString()} → ${result.optimizedTokens.toLocaleString()} tokens `,
          h("b", {}, `(saves ${saved.toLocaleString()}, ${result.reductionPercent}%)`)
        ),
        renderDiff(text, result.optimized),
        h("p", { class: "pg-meta" }, engineLine(result))
      );
      setActions(
        button("Send shorter prompt", () => sendOptimized(result, view), true),
        button("Send original", sendOriginal),
        button("Edit", editPrompt),
        ...reviewButton(result)
      );
    };

    // Optional: a shorter model rewrite that dropped a restriction. Never
    // used automatically; the user reads it and decides.
    const reviewButton = (result) =>
      result.suggestion
        ? [button("Review a shorter version", () => showResult(PTOUI.applySuggestion(result)))]
        : [];

    showAsk();
  }

  // ------------------------------------------------------------------
  // Catching the send
  // ------------------------------------------------------------------

  // Returns the prompt text if this send should be held back, else null.
  function promptToGate() {
    if (!cfg.enabled || !cfg.siteOn) return null;
    const composer = PTOSites.findComposer(adapter);
    if (!composer) return null;
    const text = PTOSites.read(composer).trim();
    if (!text) return null;
    if (PTOUI.isOptimized(text)) return null; // already optimized by the user
    return PTORules.estimateTokens(text) >= cfg.minTokens ? text : null;
  }

  function hold(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKeyDown(event) {
    if (bypass) return;

    try {
      if (event.key === "Escape" && gate) {
        hold(event);
        editPrompt();
        return;
      }

      // Plain Enter (also Ctrl/Cmd+Enter) sends; Shift/Alt+Enter and IME
      // composition do not.
      if (event.key !== "Enter" || event.shiftKey || event.altKey) return;
      if (event.isComposing || event.keyCode === 229) return;

      const composer = PTOSites.findComposer(adapter);
      if (!composer || !(composer === event.target || composer.contains(event.target))) return;

      if (gate) {
        hold(event); // already deciding; do not let a second Enter through
        return;
      }

      const text = promptToGate();
      if (text) {
        hold(event);
        openGate(text);
      }
    } catch (_) {
      /* never block the user because of our own bug */
    }
  }

  function onClick(event) {
    if (bypass) return;

    try {
      if (!PTOSites.matchSendButton(adapter, event.target)) return;

      if (gate) {
        hold(event);
        return;
      }

      const text = promptToGate();
      if (text) {
        hold(event);
        openGate(text);
      }
    } catch (_) {
      /* never block the user because of our own bug */
    }
  }

  // Capture phase on window: runs before the site's own handlers.
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("click", onClick, true);
})();

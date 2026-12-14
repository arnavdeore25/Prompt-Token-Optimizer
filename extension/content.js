(() => {
  "use strict";

  // Site-specific work (finding the chat box, reading and writing text) lives
  // in the adapters under sites/.
  const adapter = PTOSites.current();

  if (!adapter) {
    return;
  }

  let composer = null;
  let optimizeButton = null;
  let observerStarted = false;
  let attaching = false;

  const est = (text) =>
    Math.max(0, Math.ceil((text || "").trim().length / 4));

  const getComposer = () => PTOSites.findComposer(adapter);
  const readComposer = (element) => PTOSites.read(element);
  const setComposer = (element, value) => PTOSites.write(element, value);

  // The user can switch the extension off per site in the settings page.
  let enabled = false; // until the saved settings have been read
  PTOSettings.load().then((s) => {
    enabled = PTOSettings.siteEnabled(s, adapter.id);
    attach();
  });
  PTOSettings.onChange((s) => {
    enabled = PTOSettings.siteEnabled(s, adapter.id);
    if (!enabled) document.getElementById("ps-modal")?.remove();
    attach();
  });


  // ------------------------------------------------------------
  // Escape HTML
  // ------------------------------------------------------------

  function esc(value) {
    return String(value).replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char]
    );
  }

  // ------------------------------------------------------------
  // Ask background service worker to optimize
  // ------------------------------------------------------------

  function optimizePrompt(prompt) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "OPTIMIZE_PROMPT",
          prompt,
        },
        (response) => {
          if (chrome.runtime.lastError) {
            reject(
              new Error(
                chrome.runtime.lastError.message
              )
            );
            return;
          }

          if (!response?.ok) {
            reject(
              new Error(
                response?.error ||
                  "Local optimization failed"
              )
            );
            return;
          }

          resolve(response.data);
        }
      );
    });
  }

  // ------------------------------------------------------------
  // Show optimized prompt modal
  // ------------------------------------------------------------

  function showModal(original, result) {
    document
      .getElementById("ps-modal")
      ?.remove();

    const before =
      result.originalTokens ?? est(original);

    const after =
      result.optimizedTokens ??
      est(result.optimized);

    const saved = Math.max(0, before - after);

    const percentage =
      before > 0
        ? (saved / before) * 100
        : 0;

    const engineLabel =
      result.engine === "ollama"
        ? `Ollama (${result.model})`
        : "Rule-based";

    const statusMessage = (() => {
      if (result.warning) return `⚠ ${result.warning}`;

      const fallbackNote = result.fallback
        && !["too_short", "no_model_gain", "rules_shorter"].includes(result.fallback.code)
        ? `⚠ ${result.fallback.message} Used rule-based result instead. `
        : "";

      if (!result.changed) {
        if (result.engine === "rules" && result.requestedEngine === "rules") {
          return "Nothing to remove with simple rules. For wordy prompts, switch Mode to Ollama in the extension popup.";
        }
        return fallbackNote + "no safe shortening found";
      }
      return fallbackNote + "✓ preservation checks passed";
    })();

    const modal = document.createElement("div");

    modal.id = "ps-modal";

    modal.innerHTML = `
      <div class="ps-backdrop"></div>

      <div class="ps-card">

        <div class="ps-head">

          <div>
            <small>PROMPT TOKEN OPTIMIZER</small>
            <h2>Optimized prompt</h2>
          </div>

          <button id="ps-close">×</button>

        </div>

        <div class="ps-stats">

          <div>
            <small>Original</small>
            <b>${before.toLocaleString()}</b>
            <span>est. tokens</span>
          </div>

          <div>
            <small>Optimized</small>
            <b>${after.toLocaleString()}</b>
            <span>est. tokens</span>
          </div>

          <div class="green">
            <small>Saved</small>
            <b>${saved.toLocaleString()}</b>
            <span>${percentage.toFixed(1)}% less</span>
          </div>

        </div>

        <div class="cols">

          <section>
            <label>Original</label>
            <pre>${esc(original)}</pre>
          </section>

          <section>
            <label>Optimized</label>
            <pre class="opt">${esc(
              result.optimized || ""
            )}</pre>
          </section>

        </div>

        <p class="meta">
          <b>Engine:</b>
          ${esc(engineLabel)}
          &nbsp;•&nbsp;
          ${esc(statusMessage)}
        </p>

        ${
          result.suggestion
            ? `<div class="ps-suggest">
                 <span>A shorter version exists (${esc(
                   String(result.suggestion.optimizedTokens)
                 )} tokens), but it dropped a restriction.</span>
                 <button id="ps-review">Review the shorter version</button>
               </div>`
            : ""
        }

        <div class="actions">

          <button id="ps-copy">
            Copy optimized
          </button>

          <button id="ps-use">
            Use optimized prompt
          </button>

        </div>

      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector("#ps-close").onclick =
      () => modal.remove();

    const reviewButton = modal.querySelector("#ps-review");
    if (reviewButton) {
      reviewButton.onclick = () =>
        showModal(original, PTOUI.applySuggestion(result));
    }

    modal
      .querySelector(".ps-backdrop")
      .onclick = () => modal.remove();

    // Statistics count a prompt only once it has actually been used.
    let counted = false;
    // The send gate must not ask again about a prompt that went through
    // Optimize, even if it is still over the threshold.
    PTOUI.markOptimized(original);
    const markUsed = () => {
      PTOUI.markOptimized(result.optimized);
      if (counted || !result.changed) return;
      counted = true;
      PTOSettings.recordUse(before, after);
    };

    modal.querySelector("#ps-copy").onclick =
      async () => {
        try {
          await navigator.clipboard.writeText(
            result.optimized
          );

          markUsed();

          const button =
            modal.querySelector("#ps-copy");

          button.textContent = "Copied ✓";

          setTimeout(() => {
            if (button) {
              button.textContent =
                "Copy optimized";
            }
          }, 1500);
        } catch (error) {
          console.error(
            "Copy failed:",
            error
          );
        }
      };

    modal.querySelector("#ps-use").onclick =
      async () => {
        const useButton = modal.querySelector("#ps-use");

        // The chat box may have been re-created since the button was clicked.
        composer = getComposer() || composer;

        const written = composer
          ? await setComposer(composer, result.optimized)
          : { ok: false };

        if (written.ok) {
          markUsed();
          modal.remove();
          return;
        }

        // The editor did not accept the text. Keep the window open and put
        // the text on the clipboard so the user can paste it themselves.
        try {
          await navigator.clipboard.writeText(result.optimized);
          markUsed();
          useButton.textContent = "Copied — press Ctrl+V in the chat box";
        } catch (error) {
          useButton.textContent = "Could not insert — use Copy optimized";
        }
      };

  }

  // ------------------------------------------------------------
  // Create Optimize button
  // ------------------------------------------------------------

  function createOptimizeButton() {
    if (optimizeButton) {
      return optimizeButton;
    }

    const button =
      document.createElement("button");

    button.id = "ps-optimize";

    button.type = "button";

    button.textContent =
      "⚡ Optimize";

    button.title =
      "Shorten this prompt to save tokens";

    button.addEventListener(
      "click",
      async (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (!composer) {
          composer = getComposer();
        }

        if (!composer) {
          return;
        }

        const prompt =
          readComposer(composer).trim();

        if (!prompt) {
          button.textContent =
            "⚠ Enter a prompt";

          setTimeout(() => {
            if (button) {
              button.textContent =
                "⚡ Optimize";
            }
          }, 1500);

          return;
        }

        button.disabled = true;

        button.textContent =
          "⏳ Optimizing...";

        try {
          const result =
            await optimizePrompt(prompt);

          if (
            !result ||
            !result.optimized
          ) {
            throw new Error(
              "The local model returned no optimized prompt."
            );
          }

          showModal(
            prompt,
            result
          );

          button.textContent =
            "⚡ Optimize";
        } catch (error) {
          console.error(
            "Prompt optimization failed:",
            error
          );

          button.textContent =
            "❌ Failed";

          // Say what went wrong and what to do about it.
          PTOUI.toast(PTOUI.friendlyError(error));

          setTimeout(() => {
            if (button) {
              button.textContent =
                "⚡ Optimize";
            }
          }, 2000);
        } finally {
          button.disabled = false;
        }
      }
    );

    document.body.appendChild(button);

    optimizeButton = button;

    return button;
  }

  // ------------------------------------------------------------
  // Position button near composer
  // ------------------------------------------------------------

  function positionButton() {
    if (!composer || !optimizeButton) {
      return;
    }

    const rect =
      composer.getBoundingClientRect();

    const buttonRect =
      optimizeButton.getBoundingClientRect();

    let top =
      rect.top - buttonRect.height - 10;

    let left =
      rect.right - buttonRect.width;

    // If there isn't enough room above,
    // put it below the composer.
    if (top < 8) {
      top =
        rect.bottom + 10;
    }

    // Keep inside viewport
    left = Math.max(
      8,
      Math.min(
        left,
        window.innerWidth -
          buttonRect.width -
          8
      )
    );

    top = Math.max(8, top);

    optimizeButton.style.left =
      `${left}px`;

    optimizeButton.style.top =
      `${top}px`;
  }

  // ------------------------------------------------------------
  // Main attachment logic
  // ------------------------------------------------------------

  function attach() {
    if (attaching) return;

    attaching = true;

    try {
      // Switched off for this site (or settings not loaded yet): no button.
      if (!enabled) {
        composer = null;

        if (optimizeButton) {
          optimizeButton.remove();
          optimizeButton = null;
        }

        return;
      }

      const found =
        getComposer();

      if (!found) {
        composer = null;

        if (optimizeButton) {
          optimizeButton.remove();
          optimizeButton = null;
        }

        return;
      }

      composer = found;

      createOptimizeButton();

      positionButton();
    } finally {
      attaching = false;
    }
  }

  // ------------------------------------------------------------
  // Start once
  // ------------------------------------------------------------

  function startObserver() {
    if (observerStarted) {
      return;
    }

    observerStarted = true;

    const observer =
      new MutationObserver(() => {
        attach();
      });

    observer.observe(
      document.documentElement,
      {
        childList: true,
        subtree: true,
      }
    );

    window.addEventListener(
      "resize",
      positionButton,
      { passive: true }
    );

    window.addEventListener(
      "scroll",
      positionButton,
      {
        passive: true,
        capture: true,
      }
    );
  }

  // Initial load
  attach();

  startObserver();

  // AI websites frequently rebuild
  // their composer dynamically.
  setTimeout(attach, 500);
  setTimeout(attach, 1500);
  setTimeout(attach, 3000);
})();
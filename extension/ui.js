/*
 * Prompt Token Optimizer - small UI helpers shared by the content scripts.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PTOUI = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Turn a technical error into a sentence a user can act on.
  function friendlyError(error) {
    const text = String((error && error.message) || error || "").trim();

    if (/Extension context invalidated/i.test(text)) {
      return "The extension was updated or reloaded. Refresh this page and try again.";
    }
    if (/Receiving end does not exist|Could not establish connection|message port closed/i.test(text)) {
      return "The extension is not responding. Refresh this page, or reload the extension in chrome://extensions.";
    }
    if (/Failed to fetch|NetworkError|Load failed/i.test(text)) {
      return "Could not reach Ollama. Check that it is running (open the extension popup for details).";
    }
    return text || "Something went wrong. Please try again.";
  }

  // Turn a result that carries a reviewable suggestion into a normal result
  // that uses the suggested text. The warning is kept so it can be shown.
  function applySuggestion(result) {
    const s = result && result.suggestion;
    if (!s) return result;
    return Object.assign({}, result, {
      optimized: s.text,
      optimizedTokens: s.optimizedTokens,
      tokensSaved: s.tokensSaved,
      reductionPercent: s.reductionPercent,
      changed: true,
      reason: "ok",
      engine: "ollama",
      model: s.model,
      fallback: null,
      suggestion: null,
      warning: s.warning,
    });
  }

  function toast(message, durationMs) {
    document.getElementById("pg-toast")?.remove();
    const el = document.createElement("div");
    el.id = "pg-toast";
    el.setAttribute("role", "status");
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), durationMs || 6000);
  }

  // Prompts the user already ran through Optimize. The send gate skips them,
  // so a prompt that is still over the threshold is not offered again.
  const norm = (text) => String(text || "").trim();
  const optimizedTexts = new Set();

  function markOptimized(text) {
    if (norm(text)) optimizedTexts.add(norm(text));
  }

  function isOptimized(text) {
    return optimizedTexts.has(norm(text));
  }

  return { friendlyError, applySuggestion, toast, markOptimized, isOptimized };
});

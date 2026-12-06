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

  function toast(message, durationMs) {
    document.getElementById("pg-toast")?.remove();
    const el = document.createElement("div");
    el.id = "pg-toast";
    el.setAttribute("role", "status");
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), durationMs || 6000);
  }

  return { friendlyError, toast };
});

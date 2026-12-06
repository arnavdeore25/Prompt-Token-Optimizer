/*
 * Prompt Token Optimizer - settings and statistics.
 *
 * One place that knows every setting, its default, and how to check it.
 * Used by the background worker, content scripts, popup and options page.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PTOSettings = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SITES = [
    { id: "chatgpt", label: "ChatGPT" },
    { id: "claude", label: "Claude" },
    { id: "gemini", label: "Gemini" },
  ];

  const DEFAULTS = Object.freeze({
    engine: "rules", // "rules" | "ollama"
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen2.5:3b",
    targetReduction: 20, // percent; below this the model tries a stronger pass
    semanticCheck: false, // extra model call to confirm the meaning is kept
    interceptEnabled: true, // ask before sending long prompts
    interceptMinTokens: 100,
    sites: Object.freeze({ chatgpt: true, claude: true, gemini: true }),
  });

  // Ollama runs on the user's own computer; nothing else is allowed.
  const LOCAL_URL = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/;

  const toInt = (value, fallback, min, max) => {
    const n = Number(value);
    if (value === "" || value == null || !Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  function validUrl(url) {
    const m = LOCAL_URL.exec(url);
    return !!m && (m[1] === undefined || Number(m[1]) <= 65535);
  }

  // Turn whatever is stored (possibly old, partial or hand-edited) into a
  // complete, safe settings object.
  function normalize(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const url = String(r.ollamaUrl || "").trim().replace(/\/+$/, "");
    const sites = r.sites && typeof r.sites === "object" ? r.sites : {};

    return {
      engine: r.engine === "ollama" ? "ollama" : "rules",
      ollamaUrl: validUrl(url) ? url : DEFAULTS.ollamaUrl,
      ollamaModel: String(r.ollamaModel || "").trim() || DEFAULTS.ollamaModel,
      targetReduction: toInt(r.targetReduction, DEFAULTS.targetReduction, 0, 90),
      semanticCheck: r.semanticCheck === true,
      interceptEnabled: r.interceptEnabled !== false,
      interceptMinTokens: toInt(r.interceptMinTokens, DEFAULTS.interceptMinTokens, 1, 100000),
      sites: Object.fromEntries(SITES.map((s) => [s.id, sites[s.id] !== false])),
    };
  }

  // Check values typed by the user. Only keys present in `input` are checked.
  // Returns { ok, errors: { field: message } }.
  function validate(input) {
    const errors = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

    if (has("ollamaUrl")) {
      const url = String(input.ollamaUrl || "").trim().replace(/\/+$/, "");
      if (!validUrl(url)) {
        errors.ollamaUrl =
          "Use http://127.0.0.1:11434 or http://localhost:11434. Ollama runs on your own computer.";
      }
    }

    if (has("ollamaModel") && !String(input.ollamaModel || "").trim()) {
      errors.ollamaModel = "Enter a model name, for example qwen2.5:3b.";
    }

    if (has("targetReduction")) {
      const n = Number(input.targetReduction);
      if (input.targetReduction === "" || !Number.isFinite(n) || n < 0 || n > 90) {
        errors.targetReduction = "Enter a number from 0 to 90.";
      }
    }

    if (has("interceptMinTokens")) {
      const n = Number(input.interceptMinTokens);
      if (input.interceptMinTokens === "" || !Number.isInteger(n) || n < 1) {
        errors.interceptMinTokens = "Enter a whole number of 1 or more.";
      }
    }

    return { ok: Object.keys(errors).length === 0, errors };
  }

  const siteEnabled = (settings, siteId) => !(settings && settings.sites && settings.sites[siteId] === false);

  // ------------------------------------------------------------------
  // Storage (browser only)
  // ------------------------------------------------------------------

  const hasChrome = () => typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;

  function load() {
    return new Promise((resolve) => {
      if (!hasChrome()) return resolve(normalize(null));
      try {
        chrome.storage.local.get("settings", ({ settings }) => resolve(normalize(settings)));
      } catch (_) {
        resolve(normalize(null)); // extension was reloaded under us
      }
    });
  }

  async function save(patch) {
    const current = await load();
    const next = normalize({ ...current, ...patch, sites: { ...current.sites, ...((patch && patch.sites) || {}) } });
    await new Promise((resolve) => chrome.storage.local.set({ settings: next }, resolve));
    return next;
  }

  function onChange(callback) {
    if (!hasChrome()) return;
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.settings) callback(normalize(changes.settings.newValue));
      });
    } catch (_) {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------
  // Statistics: counted only when a shorter prompt is actually used.
  // ------------------------------------------------------------------

  const EMPTY_STATS = { prompts: 0, saved: 0, original: 0, optimized: 0 };

  function readStats() {
    return new Promise((resolve) => {
      if (!hasChrome()) return resolve({ ...EMPTY_STATS });
      try {
        chrome.storage.local.get("stats", ({ stats }) => resolve({ ...EMPTY_STATS, ...(stats || {}) }));
      } catch (_) {
        resolve({ ...EMPTY_STATS });
      }
    });
  }

  async function recordUse(beforeTokens, afterTokens) {
    if (!hasChrome()) return;
    try {
      const s = await readStats();
      await new Promise((resolve) =>
        chrome.storage.local.set(
          {
            stats: {
              prompts: s.prompts + 1,
              saved: s.saved + Math.max(0, beforeTokens - afterTokens),
              original: s.original + beforeTokens,
              optimized: s.optimized + afterTokens,
            },
          },
          resolve
        )
      );
    } catch (_) {
      /* ignore */
    }
  }

  function resetStats() {
    return new Promise((resolve) => chrome.storage.local.set({ stats: { ...EMPTY_STATS } }, resolve));
  }

  const averageReduction = (s) =>
    s.original > 0 ? Math.max(0, ((s.original - s.optimized) / s.original) * 100) : 0;

  return {
    SITES,
    DEFAULTS,
    normalize,
    validate,
    siteEnabled,
    load,
    save,
    onChange,
    readStats,
    recordUse,
    resetStats,
    averageReduction,
  };
});

importScripts(
  "engine/rules.js",
  "engine/validate.js",
  "engine/ollama.js",
  "engine/router.js"
);

const doFetch = (...args) => fetch(...args);

async function loadSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...PTORouter.DEFAULTS, ...(settings || {}) };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "OPTIMIZE_PROMPT") {
    loadSettings()
      .then((settings) =>
        PTORouter.optimize(message.prompt || "", settings, { fetch: doFetch })
      )
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) =>
        sendResponse({ ok: false, error: error?.message || "Optimization failed" })
      );
    return true;
  }

  if (message?.type === "ENGINE_STATUS") {
    loadSettings()
      .then(async (settings) => {
        if (settings.engine !== "ollama") {
          return { engine: "rules", ok: true, message: "Rule-based engine ready" };
        }
        const status = await PTOOllama.checkStatus({
          baseUrl: settings.ollamaUrl,
          model: settings.ollamaModel,
          fetch: doFetch,
        });
        return { engine: "ollama", model: settings.ollamaModel, ...status };
      })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error?.message }));
    return true;
  }
});

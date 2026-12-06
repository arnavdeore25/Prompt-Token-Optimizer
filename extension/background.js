importScripts(
  "settings.js",
  "engine/rules.js",
  "engine/validate.js",
  "engine/ollama.js",
  "engine/router.js"
);

const doFetch = (...args) => fetch(...args);

async function loadSettings() {
  // Router-only defaults first, then everything the user has chosen.
  return { ...PTORouter.DEFAULTS, ...(await PTOSettings.load()) };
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

  // Popup: is the chosen engine ready?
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

  // Settings page: test the values currently typed in the form (not yet saved).
  if (message?.type === "CHECK_OLLAMA") {
    const url = String(message.url || "").trim();
    const model = String(message.model || "").trim();
    const check = PTOSettings.validate({ ollamaUrl: url, ollamaModel: model });

    if (!check.ok) {
      sendResponse({ ok: false, error: Object.values(check.errors)[0] });
      return;
    }

    PTOOllama.checkStatus({
      baseUrl: url.replace(/\/+$/, ""),
      model,
      fetch: doFetch,
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error?.message }));
    return true;
  }
});

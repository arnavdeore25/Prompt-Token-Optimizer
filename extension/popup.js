const DEFAULTS = { engine: "rules", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "qwen2.5:3b", interceptEnabled: true, interceptMinTokens: 100 };

const $ = (id) => document.getElementById(id);

function setStatus(color, text, detail) {
  $("dot").style.background = color;
  $("status").textContent = text;
  $("model").textContent = detail;
}

function showHint(text) {
  $("hint").hidden = !text;
  $("hint").textContent = text || "";
}

function refreshStatus() {
  setStatus("#f59e0b", "Checking…", "");
  showHint("");

  chrome.runtime.sendMessage({ type: "ENGINE_STATUS" }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) {
      setStatus("#ef4444", "Extension error", chrome.runtime.lastError?.message || response?.error || "");
      return;
    }

    const d = response.data;

    if (d.engine === "rules") {
      setStatus("#10b981", "Rule-based engine ready", "No setup needed");
      return;
    }

    setStatus(d.ok ? "#10b981" : "#ef4444", d.ok ? "Ollama ready" : "Ollama problem", d.model || "");
    showHint(d.ok ? "" : d.message);
  });
}

async function loadSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULTS, ...(settings || {}) };
}

async function saveSettings(patch) {
  const settings = { ...(await loadSettings()), ...patch };
  await chrome.storage.local.set({ settings });
  return settings;
}

(async () => {
  const settings = await loadSettings();

  $("engine").value = settings.engine;
  $("ollamaModel").value = settings.ollamaModel;
  $("modelRow").hidden = settings.engine !== "ollama";
  $("interceptEnabled").checked = settings.interceptEnabled !== false;
  $("interceptMinTokens").value = settings.interceptMinTokens;
  $("interceptMinTokens").disabled = settings.interceptEnabled === false;

  $("engine").addEventListener("change", async (e) => {
    const engine = e.target.value;
    $("modelRow").hidden = engine !== "ollama";
    await saveSettings({ engine });
    refreshStatus();
  });

  $("ollamaModel").addEventListener("change", async (e) => {
    const ollamaModel = e.target.value.trim() || DEFAULTS.ollamaModel;
    e.target.value = ollamaModel;
    await saveSettings({ ollamaModel });
    refreshStatus();
  });

  $("interceptEnabled").addEventListener("change", async (e) => {
    $("interceptMinTokens").disabled = !e.target.checked;
    await saveSettings({ interceptEnabled: e.target.checked });
  });

  $("interceptMinTokens").addEventListener("change", async (e) => {
    const n = Math.max(1, Math.round(Number(e.target.value)) || DEFAULTS.interceptMinTokens);
    e.target.value = n;
    await saveSettings({ interceptMinTokens: n });
  });

  refreshStatus();
})();

chrome.storage.local.get(["stats"], ({ stats: s }) => {
  s = s || { prompts: 0, saved: 0, original: 0, optimized: 0 };
  $("saved").textContent = s.saved.toLocaleString();
  $("prompts").textContent = s.prompts.toLocaleString();
  const r = s.original
    ? Math.max(0, ((s.original - s.optimized) / s.original) * 100)
    : 0;
  $("reduction").textContent = r.toFixed(1) + "%";
  $("bar").style.width = Math.min(100, r) + "%";
});

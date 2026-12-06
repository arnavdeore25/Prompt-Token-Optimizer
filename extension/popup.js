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

async function showStats() {
  const s = await PTOSettings.readStats();
  const r = PTOSettings.averageReduction(s);
  $("saved").textContent = s.saved.toLocaleString();
  $("prompts").textContent = s.prompts.toLocaleString();
  $("reduction").textContent = r.toFixed(1) + "%";
  $("bar").style.width = Math.min(100, r) + "%";
}

(async () => {
  const settings = await PTOSettings.load();

  $("engine").value = settings.engine;
  $("ollamaModel").value = settings.ollamaModel;
  $("modelRow").hidden = settings.engine !== "ollama";
  $("interceptEnabled").checked = settings.interceptEnabled;
  $("interceptMinTokens").value = settings.interceptMinTokens;
  $("interceptMinTokens").disabled = !settings.interceptEnabled;

  $("engine").addEventListener("change", async (e) => {
    $("modelRow").hidden = e.target.value !== "ollama";
    await PTOSettings.save({ engine: e.target.value });
    refreshStatus();
  });

  $("ollamaModel").addEventListener("change", async (e) => {
    const saved = await PTOSettings.save({ ollamaModel: e.target.value });
    e.target.value = saved.ollamaModel;
    refreshStatus();
  });

  $("interceptEnabled").addEventListener("change", async (e) => {
    $("interceptMinTokens").disabled = !e.target.checked;
    await PTOSettings.save({ interceptEnabled: e.target.checked });
  });

  $("interceptMinTokens").addEventListener("change", async (e) => {
    const saved = await PTOSettings.save({ interceptMinTokens: e.target.value });
    e.target.value = saved.interceptMinTokens;
  });

  $("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.stats) showStats();
  });

  refreshStatus();
  showStats();
})();

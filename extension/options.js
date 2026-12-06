"use strict";

const $ = (id) => document.getElementById(id);
const FIELDS = ["ollamaUrl", "ollamaModel", "targetReduction", "interceptMinTokens"];

// ------------------------------------------------------------------
// Form <-> settings
// ------------------------------------------------------------------

function buildSiteCheckboxes() {
  const box = $("sites");
  for (const site of PTOSettings.SITES) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = `site-${site.id}`;
    const label = document.createElement("label");
    label.className = "check";
    const text = document.createElement("span");
    text.textContent = `${site.label}`;
    label.append(input, text);
    box.append(label);
  }
}

function fill(settings) {
  document.querySelector(`input[name="engine"][value="${settings.engine}"]`).checked = true;
  $("ollamaUrl").value = settings.ollamaUrl;
  $("ollamaModel").value = settings.ollamaModel;
  $("targetReduction").value = settings.targetReduction;
  $("semanticCheck").checked = settings.semanticCheck;
  $("interceptEnabled").checked = settings.interceptEnabled;
  $("interceptMinTokens").value = settings.interceptMinTokens;
  for (const site of PTOSettings.SITES) {
    $(`site-${site.id}`).checked = settings.sites[site.id];
  }
  syncDependentControls();
}

// What the user has typed right now (strings, not yet checked).
function readForm() {
  return {
    engine: document.querySelector('input[name="engine"]:checked').value,
    ollamaUrl: $("ollamaUrl").value,
    ollamaModel: $("ollamaModel").value,
    targetReduction: $("targetReduction").value,
    semanticCheck: $("semanticCheck").checked,
    interceptEnabled: $("interceptEnabled").checked,
    interceptMinTokens: $("interceptMinTokens").value,
    sites: Object.fromEntries(PTOSettings.SITES.map((s) => [s.id, $(`site-${s.id}`).checked])),
  };
}

function syncDependentControls() {
  const ollama = document.querySelector('input[name="engine"]:checked').value === "ollama";
  $("ollamaCard").classList.toggle("dim", !ollama);
  $("interceptMinTokens").disabled = !$("interceptEnabled").checked;
}

// ------------------------------------------------------------------
// Messages shown to the user
// ------------------------------------------------------------------

function showErrors(errors) {
  for (const field of FIELDS) {
    const message = errors[field] || "";
    $(`${field}-error`).textContent = message;
    $(field).setAttribute("aria-invalid", message ? "true" : "false");
  }
  const first = FIELDS.find((f) => errors[f]);
  if (first) $(first).focus();
}

function say(id, text, kind) {
  const el = $(id);
  el.textContent = text;
  el.className = "result" + (kind ? " " + kind : "");
}

let savedTimer;
function flashSaved(text) {
  say("saved", text, "good");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => say("saved", ""), 3000);
}

// ------------------------------------------------------------------
// Ollama connection test
// ------------------------------------------------------------------

function checkOllama() {
  const { ollamaUrl, ollamaModel } = readForm();
  say("testResult", "Checking…", "");

  chrome.runtime.sendMessage({ type: "CHECK_OLLAMA", url: ollamaUrl, model: ollamaModel }, (response) => {
    if (chrome.runtime.lastError || !response) {
      say("testResult", "The extension is not responding. Reload it in chrome://extensions.", "bad");
      return;
    }
    if (!response.ok) {
      say("testResult", response.error || "Test failed.", "bad");
      return;
    }

    const d = response.data;

    // Offer whatever models are installed in the model box.
    const list = $("models");
    list.replaceChildren(
      ...(d.models || []).map((name) => {
        const option = document.createElement("option");
        option.value = name;
        return option;
      })
    );

    if (d.ok) {
      say("testResult", `✓ Ollama is ready. ${d.models.length} model(s) installed.`, "good");
    } else {
      const extra = d.models && d.models.length ? ` Installed: ${d.models.join(", ")}.` : "";
      say("testResult", d.message + extra, "bad");
    }
  });
}

// ------------------------------------------------------------------
// Statistics
// ------------------------------------------------------------------

async function showStats() {
  const s = await PTOSettings.readStats();
  $("statPrompts").textContent = s.prompts.toLocaleString();
  $("statSaved").textContent = s.saved.toLocaleString();
  $("statAverage").textContent = PTOSettings.averageReduction(s).toFixed(1) + "%";
}

// ------------------------------------------------------------------
// Wiring
// ------------------------------------------------------------------

async function init() {
  buildSiteCheckboxes();
  fill(await PTOSettings.load());
  showStats();

  document.querySelectorAll('input[name="engine"]').forEach((r) => r.addEventListener("change", syncDependentControls));
  $("interceptEnabled").addEventListener("change", syncDependentControls);
  $("test").addEventListener("click", checkOllama);

  $("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm();
    const { ok, errors } = PTOSettings.validate(values);
    showErrors(errors);
    if (!ok) {
      say("saved", "Please fix the highlighted fields.", "bad");
      return;
    }
    const saved = await PTOSettings.save(values);
    fill(saved); // show the cleaned-up values that were actually stored
    flashSaved("Saved ✓");
  });

  $("defaults").addEventListener("click", async () => {
    if (!confirm("Restore all settings to their defaults?")) return;
    const saved = await PTOSettings.save({
      ...PTOSettings.DEFAULTS,
      sites: { ...PTOSettings.DEFAULTS.sites },
    });
    showErrors({});
    fill(saved);
    flashSaved("Defaults restored ✓");
  });

  $("resetStats").addEventListener("click", async () => {
    if (!confirm("Reset the statistics to zero?")) return;
    await PTOSettings.resetStats();
    showStats();
  });

  // Keep the numbers current while the page is open.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.stats) showStats();
  });
}

init();

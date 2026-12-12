"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../extension/settings.js");
const { friendlyError } = require("../extension/ui.js");

test("normalize: empty or garbage input gives the defaults", () => {
  for (const raw of [undefined, null, {}, "oops", 5, []]) {
    const n = S.normalize(raw);
    assert.equal(n.engine, "rules");
    assert.equal(n.ollamaUrl, "http://127.0.0.1:11434");
    assert.equal(n.ollamaModel, "qwen2.5:3b");
    assert.equal(n.targetReduction, 20);
    assert.equal(n.semanticCheck, false);
    assert.equal(n.interceptEnabled, true);
    assert.equal(n.interceptMinTokens, 100);
    assert.deepEqual(n.sites, { chatgpt: true, claude: true, gemini: true });
  }
});

test("normalize: keeps good values and clamps bad numbers", () => {
  const n = S.normalize({
    engine: "ollama",
    ollamaUrl: "http://localhost:9999/",
    ollamaModel: "  llama3.1:8b ",
    targetReduction: 500,
    interceptMinTokens: -4,
    semanticCheck: true,
    interceptEnabled: false,
    sites: { claude: false },
  });
  assert.equal(n.engine, "ollama");
  assert.equal(n.ollamaUrl, "http://localhost:9999");
  assert.equal(n.ollamaModel, "llama3.1:8b");
  assert.equal(n.targetReduction, 90);
  assert.equal(n.interceptMinTokens, 1);
  assert.equal(n.semanticCheck, true);
  assert.equal(n.interceptEnabled, false);
  assert.deepEqual(n.sites, { chatgpt: true, claude: false, gemini: true });
});

test("normalize: a non-local Ollama URL is never kept", () => {
  for (const url of ["http://evil.example:11434", "https://127.0.0.1:11434", "http://127.0.0.1.evil.com", "http://127.0.0.1:99999", "javascript:alert(1)"]) {
    assert.equal(S.normalize({ ollamaUrl: url }).ollamaUrl, "http://127.0.0.1:11434", url);
  }
});

test("normalize: settings saved by earlier versions still load", () => {
  const n = S.normalize({ engine: "ollama", ollamaModel: "qwen2.5:3b", interceptEnabled: true, interceptMinTokens: 50 });
  assert.equal(n.interceptMinTokens, 50);
  assert.equal(n.engine, "ollama");
});

test("validate: accepts good input", () => {
  const v = S.validate({
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen2.5:3b",
    targetReduction: 20,
    interceptMinTokens: 100,
  });
  assert.equal(v.ok, true);
  assert.deepEqual(v.errors, {});
});

test("validate: reports each bad field with a readable message", () => {
  const v = S.validate({
    ollamaUrl: "http://example.com:11434",
    ollamaModel: "   ",
    targetReduction: 120,
    interceptMinTokens: 0,
  });
  assert.equal(v.ok, false);
  assert.match(v.errors.ollamaUrl, /127\.0\.0\.1/);
  assert.match(v.errors.ollamaModel, /model name/);
  assert.match(v.errors.targetReduction, /0 to 90/);
  assert.match(v.errors.interceptMinTokens, /1 or more/);
});

test("validate: only checks the fields it is given", () => {
  assert.equal(S.validate({ interceptMinTokens: 30 }).ok, true);
  assert.equal(S.validate({}).ok, true);
  assert.equal(S.validate({ interceptMinTokens: 2.5 }).ok, false);
  assert.equal(S.validate({ interceptMinTokens: "" }).ok, false);
});

test("siteEnabled: on unless switched off", () => {
  assert.equal(S.siteEnabled({ sites: { claude: false } }, "claude"), false);
  assert.equal(S.siteEnabled({ sites: { claude: false } }, "gemini"), true);
  assert.equal(S.siteEnabled({}, "chatgpt"), true);
  assert.equal(S.siteEnabled(null, "chatgpt"), true);
});

test("averageReduction", () => {
  assert.equal(S.averageReduction({ original: 0, optimized: 0 }), 0);
  assert.equal(S.averageReduction({ original: 200, optimized: 150 }), 25);
  assert.equal(S.averageReduction({ original: 100, optimized: 120 }), 0);
});

test("friendlyError: turns technical errors into advice", () => {
  assert.match(friendlyError(new Error("Extension context invalidated.")), /Refresh this page/);
  assert.match(friendlyError(new Error("Could not establish connection. Receiving end does not exist.")), /not responding/);
  assert.match(friendlyError(new TypeError("Failed to fetch")), /Ollama/);
  assert.equal(friendlyError(new Error("Model not found. Run: ollama pull x")), "Model not found. Run: ollama pull x");
  assert.match(friendlyError(undefined), /Something went wrong/);
});

test("applySuggestion: turns a suggestion into a normal, usable result", () => {
  const { applySuggestion } = require("../extension/ui.js");
  const result = {
    optimized: "original", originalTokens: 125, optimizedTokens: 125, tokensSaved: 0, reductionPercent: 0,
    changed: false, engine: "rules", model: null, fallback: { code: "llm_rejected", message: "x" },
    suggestion: { text: "short", optimizedTokens: 50, tokensSaved: 75, reductionPercent: 60, model: "m", warning: "careful" },
  };
  const out = applySuggestion(result);
  assert.equal(out.optimized, "short");
  assert.equal(out.optimizedTokens, 50);
  assert.equal(out.originalTokens, 125);
  assert.equal(out.changed, true);
  assert.equal(out.engine, "ollama");
  assert.equal(out.fallback, null);
  assert.equal(out.suggestion, null);
  assert.equal(out.warning, "careful");
  assert.equal(result.optimized, "original"); // input not modified
});

test("applySuggestion: leaves a result without a suggestion untouched", () => {
  const { applySuggestion } = require("../extension/ui.js");
  const result = { optimized: "a", changed: true };
  assert.equal(applySuggestion(result), result);
});

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const router = require("../extension/engine/router.js");
const ollama = require("../extension/engine/ollama.js");
const { validate } = require("../extension/engine/validate.js");

// ------------------------------------------------------------------
// Fake Ollama
// ------------------------------------------------------------------

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

// replies: array of strings (model answers, in call order) or Error / {status, body}
function fakeFetch(replies) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, body: init && init.body ? JSON.parse(init.body) : null });
    const next = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (next instanceof Error) throw next;
    if (next && typeof next === "object") return jsonResponse(next.status, next.body || {});
    return jsonResponse(200, { response: next });
  };
  fn.calls = calls;
  return fn;
}

const LONG =
  "Hello! I was wondering if you could please help me with a task. I need you to write a Python script " +
  "that reads data.csv and prints the 5 largest values in the amount column. Do not use pandas. " +
  "Please make sure the code is well commented, and basically keep it simple. Thank you so much!";

const GOOD_REWRITE =
  "Write a simple, commented Python script that reads data.csv and prints the 5 largest values in the amount column. Do not use pandas.";

const settings = { engine: "ollama" };

// ------------------------------------------------------------------
// Router: rules engine (default)
// ------------------------------------------------------------------

test("default engine is rules and never calls fetch", async () => {
  const fetch = fakeFetch(["unused"]);
  const r = await router.optimize(LONG, {}, { fetch });
  assert.equal(r.engine, "rules");
  assert.equal(fetch.calls.length, 0);
  assert.equal(r.changed, true);
});

// ------------------------------------------------------------------
// Router: ollama engine
// ------------------------------------------------------------------

test("ollama: uses a valid, shorter model rewrite", async () => {
  const fetch = fakeFetch([GOOD_REWRITE]);
  const r = await router.optimize(LONG, settings, { fetch });
  assert.equal(r.engine, "ollama");
  assert.equal(r.optimized, GOOD_REWRITE);
  assert.equal(r.model, "qwen2.5:3b");
  assert.ok(r.tokensSaved > 0);
  assert.equal(fetch.calls[0].url, "http://127.0.0.1:11434/api/generate");
  assert.match(fetch.calls[0].body.prompt, /<prompt>/);
});

test("ollama: output wrappers are cleaned", async () => {
  const fetch = fakeFetch([`Optimized prompt: "${GOOD_REWRITE}"`]);
  const r = await router.optimize(LONG, settings, { fetch });
  assert.equal(r.optimized, GOOD_REWRITE);
});

test("ollama: rewrite that drops a number is rejected, rules result used", async () => {
  const bad = "Write a Python script that reads data.csv and prints the largest values. Do not use pandas.";
  const fetch = fakeFetch([bad]);
  const r = await router.optimize(LONG, settings, { fetch });
  assert.equal(r.engine, "rules");
  assert.equal(r.fallback.code, "llm_rejected");
  assert.match(r.fallback.message, /number 5/);
  assert.equal(fetch.calls.length, 2); // normal + aggressive both tried
});

test("ollama: rewrite that drops a negation is rejected", async () => {
  const bad = "Write a Python script that reads data.csv and prints the 5 largest values in the amount column using pandas.";
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch([bad]) });
  assert.equal(r.engine, "rules");
  assert.match(r.fallback.message, /negation/);
});

test("ollama: rewrite that drops a file name is rejected", async () => {
  const bad = "Write a commented Python script that prints the 5 largest values in the amount column. Do not use pandas.";
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch([bad]) });
  assert.equal(r.engine, "rules");
  assert.match(r.fallback.message, /data\.csv/);
});

test("ollama: aggressive pass runs when first rewrite saves too little", async () => {
  const barelyShorter = LONG.replace("Thank you so much!", "").replace("Hello! ", "");
  const fetch = fakeFetch([barelyShorter, GOOD_REWRITE]);
  const r = await router.optimize(LONG, { engine: "ollama", targetReduction: 50 }, { fetch });
  assert.equal(fetch.calls.length, 2);
  assert.equal(r.optimized, GOOD_REWRITE);
});

test("ollama: aggressive pass skipped when target already met", async () => {
  const fetch = fakeFetch([GOOD_REWRITE]);
  await router.optimize(LONG, { engine: "ollama", targetReduction: 10 }, { fetch });
  assert.equal(fetch.calls.length, 1);
});

test("ollama: short prompts skip the model", async () => {
  const fetch = fakeFetch(["unused"]);
  const r = await router.optimize("Write a haiku about rain.", settings, { fetch });
  assert.equal(fetch.calls.length, 0);
  assert.equal(r.fallback.code, "too_short");
});

test("ollama: semantic check rejects a rewrite the judge dislikes", async () => {
  const fetch = fakeFetch([GOOD_REWRITE, GOOD_REWRITE, "NO"]);
  const r = await router.optimize(LONG, { engine: "ollama", semanticCheck: true, targetReduction: 10 }, { fetch });
  assert.equal(r.engine, "rules");
  assert.match(r.fallback.message, /meaning/);
});

test("ollama: semantic check accepts when judge says YES", async () => {
  const fetch = fakeFetch([GOOD_REWRITE, "YES"]);
  const r = await router.optimize(LONG, { engine: "ollama", semanticCheck: true, targetReduction: 10 }, { fetch });
  assert.equal(r.engine, "ollama");
});

// ------------------------------------------------------------------
// Router: failure modes always fall back to rules
// ------------------------------------------------------------------

const failureCases = [
  ["ollama_offline", new TypeError("fetch failed")],
  ["ollama_origin_blocked", { status: 403, body: {} }],
  ["model_missing", { status: 404, body: { error: "model not found" } }],
  ["ollama_error", { status: 500, body: { error: "boom" } }],
];

for (const [code, reply] of failureCases) {
  test(`ollama failure ${code} falls back to rules with a clear code`, async () => {
    const r = await router.optimize(LONG, settings, { fetch: fakeFetch([reply]) });
    assert.equal(r.engine, "rules");
    assert.equal(r.requestedEngine, "ollama");
    assert.equal(r.fallback.code, code);
    assert.ok(r.fallback.message.length > 10);
    assert.equal(r.changed, true); // rules still helped
  });
}

test("ollama failure: timeout is reported", async () => {
  const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch([abort]) });
  assert.equal(r.fallback.code, "ollama_timeout");
});

test("ollama failure: empty model answer", async () => {
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch(["   "]) });
  assert.equal(r.fallback.code, "empty_response");
});

// ------------------------------------------------------------------
// Validator
// ------------------------------------------------------------------

test("validate: accepts a faithful shorter rewrite", () => {
  assert.equal(validate(LONG, GOOD_REWRITE).passed, true);
});

test("validate: rejects dropped acronym but allows case change", () => {
  const original = "Please check the whole PDF carefully and follow the IEEE format for every single reference listed.";
  assert.equal(validate(original, "Check the pdf and follow IEEE format.").passed, true);
  const v = validate(original, "Check the whole file and follow the format.");
  assert.equal(v.passed, false);
  assert.ok(v.failures.some((f) => /ieee/i.test(f)));
});

test("validate: rejects longer output and empty output", () => {
  assert.equal(validate("Write a poem.", "Please write a really nice poem.").passed, false);
  assert.equal(validate("Write a poem.", "").passed, false);
});

// ------------------------------------------------------------------
// Ollama helpers
// ------------------------------------------------------------------

test("cleanModelOutput strips think blocks, tags, labels, quotes and fences", () => {
  const c = ollama.cleanModelOutput;
  assert.equal(c("<think>hmm</think>Do it.", "orig"), "Do it.");
  assert.equal(c("<prompt>Do it.</prompt>", "orig"), "Do it.");
  assert.equal(c("Here is the shortened prompt: Do it.", "orig"), "Do it.");
  assert.equal(c('"Do it."', "orig"), "Do it.");
  assert.equal(c("```\nDo it.\n```", "orig"), "Do it.");
  // keep fences when the original had code
  assert.equal(c("```js\nx\n```", "see ```js\nx\n```"), "```js\nx\n```");
});

test("compress sets a context window large enough for long prompts", async () => {
  const fetch = fakeFetch(["ok"]);
  await ollama.compress("word ".repeat(4000), { baseUrl: "http://127.0.0.1:11434", fetch });
  assert.ok(fetch.calls[0].body.options.num_ctx > 4096);
});

test("checkStatus reports ready, missing model and offline", async () => {
  const tags = (names) => ({ status: 200, body: { models: names.map((name) => ({ name })) } });

  const ok = await ollama.checkStatus({ baseUrl: "http://x", fetch: fakeFetch([tags(["qwen2.5:3b"])]) });
  assert.equal(ok.ok, true);

  const missing = await ollama.checkStatus({ baseUrl: "http://x", fetch: fakeFetch([tags(["llama3:8b"])]) });
  assert.equal(missing.code, "model_missing");

  const off = await ollama.checkStatus({ baseUrl: "http://x", fetch: fakeFetch([new TypeError("x")]) });
  assert.equal(off.code, "ollama_offline");
});

test("validate: rejects a rewrite that invents content", () => {
  const original =
    "Check the entire pdf and go through every word, following the IEEE standard format, and use simple everyday English.";
  const invented =
    "Write a polite email to your boss about being late because of heavy traffic. Follow IEEE format.";
  const v = validate(original, invented);
  assert.equal(v.passed, false);
  assert.ok(v.failures.some((f) => /added content/.test(f)));
});

// ------------------------------------------------------------------
// Validator: equivalent wording is accepted, real losses are not
// ------------------------------------------------------------------

const NEG = "Do not use pandas for this task, and make sure the script is well documented for new users.";

test("validate: 'not use' may become 'avoid'", () => {
  assert.equal(validate(NEG, "Avoid pandas; document the script well for new users.").passed, true);
});

test("validate: 'should not be able to detect' may become 'undetectable'", () => {
  const original =
    "Please write the report so that any detection tool should not be able to detect it, and keep the tone formal throughout.";
  assert.equal(validate(original, "Write the report so any tool finds it undetectable. Keep the tone formal.").passed, true);
});

test("validate: dropping the restriction entirely is still rejected", () => {
  const v = validate(NEG, "Use pandas; document the script well for new users.");
  assert.equal(v.passed, false);
  assert.ok(v.failures.some((f) => /constraint missing: negation/.test(f)));
});

test("validate: 'only' may become 'just' but not vanish", () => {
  const original = "Explain the bug and point out only the faulty line from the function, using simple words please.";
  assert.equal(validate(original, "Explain the bug, pointing to just the faulty line, in simple words.").passed, true);
  const v = validate("Show only the faulty line from the function and describe the bug in simple words.", "Show the faulty line and describe the bug simply.");
  assert.ok(v.failures.some((f) => /constraint missing: only/.test(f)));
});

test("validate: 'must' may become 'need to' or 'should'", () => {
  const original = "The answer must include a short example and must stay under one hundred words overall.";
  assert.equal(validate(original, "Answer needs a short example, under one hundred words.").passed, true);
});

test("router: unusable rewrite explains itself in plain words, without repeats", async () => {
  const bad = "Write a Python script that reads data.csv and prints the largest values. Do not use pandas.";
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch([bad]) });
  assert.equal(r.fallback.code, "llm_rejected");
  assert.match(r.fallback.message, /^The model's rewrite was not used: /);
  assert.match(r.fallback.message, /it dropped the number 5/);
  const parts = r.fallback.message.split("; ");
  assert.equal(new Set(parts).size, parts.length, "no repeated reasons");
});

// ------------------------------------------------------------------
// Reviewable suggestion: shorter rewrite that only dropped a restriction
// ------------------------------------------------------------------

const NOT_PROMPT =
  "Write a short description for our new water bottle. It is made of steel and keeps drinks cold for a long time. Write a description that mentions the leak-proof lid, the wide mouth, not the plastic cap, and the easy cleaning. Make the tone friendly and keep it simple.";
const NOT_REWRITE =
  "Write a friendly, simple description of our new steel water bottle that keeps drinks cold, with a leak-proof lid, wide mouth and easy cleaning.";

test("suggestion: a rewrite rejected only for a dropped 'not' is offered, never used automatically", async () => {
  const r = await router.optimize(NOT_PROMPT, settings, { fetch: fakeFetch([NOT_REWRITE]) });
  // the safe default is unchanged
  assert.equal(r.optimized, NOT_PROMPT);
  assert.equal(r.changed, false);
  assert.equal(r.engine, "rules");
  assert.equal(r.fallback.code, "llm_rejected");
  // the rewrite is offered for review
  assert.equal(r.suggestion.text, NOT_REWRITE);
  assert.ok(r.suggestion.optimizedTokens < r.originalTokens);
  assert.ok(r.suggestion.tokensSaved > 0);
  assert.match(r.suggestion.warning, /dropped a restriction/);
  assert.match(r.suggestion.warning, /Check it before using it/);
});

test("suggestion: absent when the rewrite passes (result has no suggestion field)", async () => {
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch([GOOD_REWRITE]) });
  assert.equal(r.engine, "ollama");
  assert.equal("suggestion" in r, false);
});

test("suggestion: absent for rules engine and for a plain rules result", async () => {
  const r = await router.optimize(LONG, {}, { fetch: fakeFetch(["unused"]) });
  assert.equal("suggestion" in r, false);
});

test("suggestion: never offered when the rewrite also dropped a number, code or link", async () => {
  const bad = "Write a Python script that reads data.csv and prints the largest values. Use pandas.";
  const r = await router.optimize(LONG, settings, { fetch: fakeFetch([bad]) });
  assert.equal("suggestion" in r, false);
  const bad2 = "Write a Python script that reads data.csv and prints the 5 largest values.";
  const r2 = await router.optimize(LONG, settings, { fetch: fakeFetch([bad2]) });
  // dropped only "Do not" -> reviewable, but the number is kept
  assert.ok(r2.suggestion);
  const bad3 = "Write a script that reads data.csv and prints the largest values.";
  const r3 = await router.optimize(LONG, settings, { fetch: fakeFetch([bad3]) });
  assert.equal("suggestion" in r3, false); // dropped the number 5 as well
});

test("suggestion: not offered when it is not shorter than what is returned", async () => {
  const longer = NOT_PROMPT + " Please also add a slogan.";
  const r = await router.optimize(NOT_PROMPT, settings, { fetch: fakeFetch([longer]) });
  assert.equal("suggestion" in r, false);
});

test("suggestion: not offered when Ollama is offline", async () => {
  const r = await router.optimize(NOT_PROMPT, settings, { fetch: fakeFetch([new TypeError("Failed to fetch")]) });
  assert.equal("suggestion" in r, false);
});

test("suggestion: the semantic check does not create one", async () => {
  const r = await router.optimize(LONG, { engine: "ollama", semanticCheck: true }, { fetch: fakeFetch([GOOD_REWRITE, "NO"]) });
  assert.equal("suggestion" in r, false);
});

// ------------------------------------------------------------------
// Real case: a statistics prompt shortened by qwen2.5:3b in ChatGPT
// (145 -> 31 estimated tokens, accepted by the validator).
// ------------------------------------------------------------------

const STATS_PROMPT =
  "Teach me one statistical sum wherein there will be class width given, followed by frequencies. " +
  "There will be missing frequencies in the list of frequency, either one missing frequency or two " +
  "missing frequencies, and total frequency will be given, mean will be given. I need to find out " +
  "what is the missing frequency. If there is one missing frequency, represent it using X. If there " +
  "is second missing frequency, represent it using X, Y. Give me two sums, one with one missing " +
  "frequency and second with two missing frequencies, plus solution as well for how to solve.";

const STATS_REWRITE =
  "Find missing freq in class width sum, given freq, tot freq, mean. Solve for X or X,Y. Two sums, solutions.";

test("real case: validator accepts the statistics rewrite", () => {
  assert.equal(validate(STATS_PROMPT, STATS_REWRITE).passed, true);
});

test("real case: router uses the statistics rewrite from Ollama", async () => {
  const r = await router.optimize(STATS_PROMPT, settings, { fetch: fakeFetch([STATS_REWRITE]) });
  assert.equal(r.engine, "ollama");
  assert.equal(r.changed, true);
  assert.equal(r.optimized, STATS_REWRITE);
  assert.ok(r.optimizedTokens < r.originalTokens);
});

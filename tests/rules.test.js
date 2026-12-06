"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { optimize, estimateTokens, verify } = require("../extension/engine/rules.js");

// ------------------------------------------------------------------
// Token estimate
// ------------------------------------------------------------------

test("estimateTokens: empty and basic", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("   "), 0);
  assert.ok(estimateTokens("Hello world") >= 2);
  assert.ok(estimateTokens("a ".repeat(100)) > estimateTokens("a ".repeat(10)));
});

// ------------------------------------------------------------------
// Compression behaviour
// ------------------------------------------------------------------

test("removes greeting, polite wrapper and closing thanks", () => {
  const r = optimize(
    "Hey there, can you please explain how binary search works? Thanks in advance!"
  );
  assert.equal(r.changed, true);
  assert.equal(r.optimized, "Explain how binary search works?");
});

test("removes 'I want you to' and capitalises the next word", () => {
  const r = optimize("I want you to write a haiku about autumn leaves falling slowly.");
  assert.equal(r.optimized, "Write a haiku about autumn leaves falling slowly.");
});

test("shortens verbose phrases", () => {
  const r = optimize(
    "In order to deploy the app, we need to build it prior to uploading, due to the fact that the server is strict."
  );
  assert.match(r.optimized, /^To deploy the app/);
  assert.match(r.optimized, /before uploading/);
  assert.match(r.optimized, /because the server/);
});

test("removes duplicate sentences but keeps first occurrence", () => {
  const r = optimize(
    "Summarize the report in three bullets. Keep it professional. Summarize the report in three bullets. Keep it professional."
  );
  assert.equal(r.optimized, "Summarize the report in three bullets. Keep it professional.");
  assert.ok(r.changes.some((c) => c.type === "duplicate-sentence"));
});

test("collapses whitespace and blank lines but keeps paragraphs", () => {
  const r = optimize("Line one   has   gaps.\n\n\n\nLine two.   \nLine three is the longest line here.");
  assert.ok(!/ {2}/.test(r.optimized));
  assert.ok(!/\n{3}/.test(r.optimized));
  assert.ok(r.optimized.includes("\n\n"));
});

test("does not strip a real question that merely starts with 'can you'", () => {
  const text = "Can you swim across the lake in under ten minutes without stopping at all?";
  const r = optimize(text);
  assert.equal(r.optimized, text);
});

// ------------------------------------------------------------------
// Protection
// ------------------------------------------------------------------

test("code blocks are preserved byte-for-byte", () => {
  const code = "```js\nfunction  basically()   {\n  // please   keep   this\n  return 1;\n}\n```";
  const r = optimize(`Hello, can you please basically fix this function for me?\n\n${code}\n\nThanks!`);
  assert.ok(r.optimized.includes(code));
  assert.equal(r.changed, true);
});

test("inline code, URLs and quoted strings are untouched", () => {
  const text =
    'Hi, please basically check `foo  bar()` at https://example.com/a?b=1&c=2. and the message "basically  broken" in order to debug it.';
  const r = optimize(text);
  assert.ok(r.optimized.includes("`foo  bar()`"));
  assert.ok(r.optimized.includes("https://example.com/a?b=1&c=2"));
  assert.ok(r.optimized.includes('"basically  broken"'));
});

test("numbers and negations survive", () => {
  const r = optimize(
    "Hello! I would like you to list 12 items. Do not include prices, only names, and never exceed 3 words each. Thank you so much."
  );
  assert.ok(r.optimized.includes("12"));
  assert.ok(r.optimized.includes("3"));
  assert.match(r.optimized, /Do not include/);
  assert.match(r.optimized, /only names/);
  assert.match(r.optimized, /never exceed/);
});

// ------------------------------------------------------------------
// Fallbacks
// ------------------------------------------------------------------

test("already concise prompt is returned unchanged", () => {
  const text = "List three prime numbers.";
  const r = optimize(text);
  assert.equal(r.changed, false);
  assert.equal(r.optimized, text);
  assert.equal(r.tokensSaved, 0);
});

test("empty input", () => {
  const r = optimize("   ");
  assert.equal(r.changed, false);
  assert.equal(r.optimized, "   ");
});

test("greeting-only prompt falls back to original", () => {
  const r = optimize("Hi there");
  assert.equal(r.changed, false);
  assert.equal(r.optimized, "Hi there");
});

test("text with reserved private-use characters is left alone", () => {
  const text = "Hello please basically do this  thing";
  const r = optimize(text);
  assert.equal(r.changed, false);
  assert.equal(r.optimized, text);
});

test("never returns a longer or equal prompt", () => {
  const samples = [
    "x",
    "Write a poem.",
    "Please.",
    "Hello, hello, hello.",
    "Explain TCP. Explain TCP.",
  ];
  for (const s of samples) {
    const r = optimize(s);
    assert.ok(r.optimizedTokens <= r.originalTokens, s);
  }
});

// ------------------------------------------------------------------
// Verification
// ------------------------------------------------------------------

test("verify detects missing number, URL and negation", () => {
  const v = verify(
    "Do not use https://a.com with 42 items",
    "use with items"
  );
  assert.equal(v.passed, false);
  assert.ok(v.failures.some((f) => f.includes("number")));
  assert.ok(v.failures.some((f) => f.includes("URL")));
  assert.ok(v.failures.some((f) => f.includes("negation")));
});

// ------------------------------------------------------------------
// Corpus report: realistic prompts, savings must be meaningful & safe
// ------------------------------------------------------------------

const CORPUS = [
  {
    name: "chatty coding request",
    text:
      "Hey, hi there! So basically I was wondering if you could please help me with something. " +
      "I want you to write a Python function that reverses a linked list. " +
      "I want you to write a Python function that reverses a linked list. " +
      "Actually, it is important to note that it must not use recursion, and it should run in O(n) time. " +
      "In order to make it clear, add comments. Thank you so much in advance!",
    minReduction: 20,
  },
  {
    name: "verbose summary request",
    text:
      "Hello! Could you please kindly summarize the following article for me. " +
      "I would like you to keep the summary under 100 words. " +
      "Please make sure that, in the event that there are numbers, you keep them. " +
      "Keep the summary under 100 words. Thanks a lot!",
    minReduction: 15,
  },
  {
    name: "code with filler around it",
    text:
      "Hi! Can you please basically look at this code and tell me why it fails?\n\n" +
      "```python\ndef f(x):\n    return x  +  1\n```\n\n" +
      "Please do not rewrite the whole thing, only point out the bug. Thanks in advance.",
    minReduction: 8,
  },
];

for (const sample of CORPUS) {
  test(`corpus: ${sample.name}`, () => {
    const r = optimize(sample.text);
    console.log(
      `  [${sample.name}] ${r.originalTokens} -> ${r.optimizedTokens} tokens ` +
        `(${r.reductionPercent}% saved)\n    ${JSON.stringify(r.optimized)}`
    );
    assert.equal(r.changed, true, r.reason);
    assert.ok(r.reductionPercent >= sample.minReduction, `only ${r.reductionPercent}%`);
    assert.equal(verify(sample.text, r.optimized).passed, true);
  });
}

test("thank-you sentences are removed in the middle of a prompt too", () => {
  const r = optimize(
    "Explain how DNS works in simple words. Thanks in advance! Keep it under 100 words and give one example."
  );
  assert.equal(
    r.optimized,
    "Explain how DNS works in simple words. Keep it under 100 words and give one example."
  );
});

test("'Thanks,' used as part of a longer sentence is kept", () => {
  const text = "Thanks, that worked. Now explain the second error message from my last paste in detail please.";
  assert.ok(optimize(text).optimized.startsWith("Thanks, that worked."));
});

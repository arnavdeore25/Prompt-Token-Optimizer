"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { diff } = require("../extension/engine/diff.js");

const join = (ops, types) => ops.filter((o) => types.includes(o.type)).map((o) => o.text).join("");

test("identical text is one 'same' piece", () => {
  assert.deepEqual(diff("a b c", "a b c"), [{ type: "same", text: "a b c" }]);
});

test("removed words are marked del and rebuild the original", () => {
  const before = "Hey there, can you please explain DNS?";
  const after = "Explain DNS?";
  const ops = diff(before, after);
  assert.equal(join(ops, ["same", "del"]), before);
  assert.equal(join(ops, ["same", "add"]), after);
  assert.ok(ops.some((o) => o.type === "del" && o.text.includes("please")));
});

test("rewritten words show as del plus add", () => {
  const ops = diff("write an email now", "write a message now");
  assert.equal(join(ops, ["same", "del"]), "write an email now");
  assert.equal(join(ops, ["same", "add"]), "write a message now");
  assert.ok(ops.some((o) => o.type === "add"));
});

test("newlines and spacing are preserved", () => {
  const before = "line one\n\nline two  spaced";
  const after = "line one\nline two";
  const ops = diff(before, after);
  assert.equal(join(ops, ["same", "del"]), before);
  assert.equal(join(ops, ["same", "add"]), after);
});

test("empty sides", () => {
  assert.deepEqual(diff("", "new text"), [{ type: "add", text: "new text" }]);
  assert.deepEqual(diff("old text", ""), [{ type: "del", text: "old text" }]);
  assert.deepEqual(diff("", ""), []);
});

test("huge inputs are skipped instead of freezing the page", () => {
  const big = (n) => Array.from({ length: n }, (_, i) => "w" + i).join(" ");
  assert.equal(diff(big(3000), big(3000).replace(/w/g, "x")), null);
});

/*
 * Prompt Token Optimizer - word diff.
 *
 * PTODiff.diff(before, after) -> [{ type: "same" | "del" | "add", text }]
 * Whitespace is kept as tokens, so joining the "same" and "del" pieces gives
 * back `before`, and joining the "same" and "add" pieces gives back `after`.
 * Returns null when the texts are too large to diff cheaply.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PTODiff = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_CELLS = 4000000;

  const tokenize = (s) => String(s).split(/(\s+)/).filter((t) => t !== "");

  function diff(before, after) {
    const A = tokenize(before);
    const B = tokenize(after);

    // Common start and end need no comparison.
    let start = 0;
    while (start < A.length && start < B.length && A[start] === B[start]) start++;
    let endA = A.length;
    let endB = B.length;
    while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
      endA--;
      endB--;
    }

    const a = A.slice(start, endA);
    const b = B.slice(start, endB);
    const n = a.length;
    const m = b.length;

    if (n * m > MAX_CELLS) return null;

    // Longest-common-subsequence table.
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i * width + j] =
          a[i] === b[j]
            ? table[(i + 1) * width + j + 1] + 1
            : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }

    const ops = [];
    const push = (type, text) => {
      const last = ops[ops.length - 1];
      if (last && last.type === type) last.text += text;
      else ops.push({ type, text });
    };

    if (start) push("same", A.slice(0, start).join(""));

    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        push("same", a[i]);
        i++;
        j++;
      } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
        push("del", a[i]);
        i++;
      } else {
        push("add", b[j]);
        j++;
      }
    }
    while (i < n) push("del", a[i++]);
    while (j < m) push("add", b[j++]);

    if (endA < A.length) push("same", A.slice(endA).join(""));

    return ops;
  }

  return { diff };
});

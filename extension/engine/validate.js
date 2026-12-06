/*
 * Prompt Token Optimizer - validation for model-written rewrites.
 *
 * A rewrite is only accepted if it keeps everything critical from the
 * original: code, URLs, numbers, negations (checked by PTORules.verify) plus
 * file names, identifiers and acronyms, and it must not be longer.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./rules.js"));
  } else {
    root.PTOValidate = factory(root.PTORules);
  }
})(typeof self !== "undefined" ? self : this, function (rules) {
  "use strict";

  const FILE_EXT =
    "py|js|ts|tsx|jsx|json|md|txt|csv|html|css|java|cpp|c|h|cs|go|rs|rb|php|sql|yml|yaml|xml|" +
    "pdf|docx|xlsx|pptx|png|jpg|zip|sh|bat|ipynb";

  // Acronyms (IEEE, PDF), snake_case, camelCase and file names.
  const IDENT_RE = new RegExp(
    String.raw`\b(?:[A-Z]{2,}[A-Za-z0-9]*|[a-z]+(?:_[a-z0-9]+)+|[a-z]+[A-Z][A-Za-z0-9]*|[\w-]+\.(?:${FILE_EXT}))\b`,
    "g"
  );

  function distinctLower(text, re) {
    return new Set((text.match(re) || []).map((s) => s.toLowerCase()));
  }

  const STOP = new Set(
    ("this that with from have will would could should about into your their there which while " +
      "where when what also each than then them they were been being does done just more most " +
      "some such only very make made like need want please").split(" ")
  );

  // Share of the candidate's content words that never appear in the original
  // (compared by 5-letter stem). A high share means the model made things up.
  function novelWordShare(original, candidate) {
    const stem = (w) => w.slice(0, 5);
    const words = (t) =>
      (t.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !STOP.has(w));

    const known = new Set(words(original).map(stem));
    const candWords = words(candidate);
    if (candWords.length < 6) return { share: 0, novel: [] };

    const novel = candWords.filter((w) => !known.has(stem(w)));
    return { share: novel.length / candWords.length, novel: [...new Set(novel)] };
  }

  const MAX_NOVEL_SHARE = 0.3;

  // Restrictions the rewrite must keep. Each family is satisfied by the same
  // word OR an equivalent ("not use" -> "avoid", "not detect" -> "undetectable").
  // Losing every trace of a family means a restriction was probably dropped.
  const NEG_WORDS = String.raw`not|no|never|without|cannot|nor|neither|none|nothing|avoid|avoiding`;
  const CONSTRAINT_FAMILIES = [
    {
      label: "negation (not, never, without)",
      original: new RegExp(String.raw`\b(?:${NEG_WORDS})\b|n['’]t\b`, "i"),
      kept: new RegExp(
        String.raw`\b(?:${NEG_WORDS}|prevent|prevents|exclude|excluding|unable|stop|refrain|forbid|ban)\b` +
          String.raw`|n['’]t\b|\b(?:un|in|im|non-?)[a-z]{3,}(?:able|ible)\b|\bnon-?[a-z]{3,}\b`,
        "i"
      ),
    },
    {
      label: "only",
      original: /\bonly\b/i,
      kept: /\b(?:only|just|solely|exclusively|merely|at most|maximum|max|no more than|limited to|nothing but)\b/i,
    },
    {
      label: "except/unless",
      original: /\b(?:except|unless)\b/i,
      kept: /\b(?:except|unless|excluding|exclude|apart from|other than|besides|but not|if not)\b/i,
    },
    {
      label: "must",
      original: /\bmust\b/i,
      kept: /\b(?:must|need|needs|needed|require|required|requires|have to|has to|should|ensure|always|mandatory)\b/i,
    },
  ];

  function constraintFailures(original, candidate) {
    return CONSTRAINT_FAMILIES.filter((f) => f.original.test(original) && !f.kept.test(candidate)).map(
      (f) => `constraint missing: ${f.label}`
    );
  }

  function validate(original, candidate) {
    const failures = [];

    if (!candidate || !candidate.trim()) {
      return { passed: false, failures: ["empty output"] };
    }

    if (/[-]/.test(candidate)) {
      failures.push("output contains reserved characters");
    }

    failures.push(...rules.verify(original, candidate, { skipNegation: true }).failures);
    failures.push(...constraintFailures(original, candidate));

    const before = distinctLower(original, new RegExp(IDENT_RE.source, "g"));
    const after = distinctLower(candidate, new RegExp(IDENT_RE.source, "g"));
    // Compare against the candidate's plain lowercase text too, so "pdf" and
    // "PDF" count as the same thing.
    const candidateLower = candidate.toLowerCase();
    for (const item of before) {
      if (!after.has(item) && !candidateLower.includes(item)) {
        failures.push(`identifier missing: ${item}`);
      }
    }

    const novelty = novelWordShare(original, candidate);
    if (novelty.share > MAX_NOVEL_SHARE) {
      failures.push(`added content not in original: ${novelty.novel.slice(0, 5).join(", ")}`);
    }

    if (rules.estimateTokens(candidate) >= rules.estimateTokens(original)) {
      failures.push("not shorter than original");
    }

    return { passed: failures.length === 0, failures };
  }

  return { validate };
});

/*
 * Prompt Token Optimizer - rule-based engine.
 *
 * Deterministic prompt compressor. No model, no network, no setup.
 * Loads as a plain script (content script / importScripts) or via require().
 *
 *   PTORules.optimize(text, options?) -> {
 *     optimized, originalTokens, optimizedTokens, tokensSaved,
 *     reductionPercent, changed, changes: [{type, count}], reason
 *   }
 *
 * Safety model: code, inline code, URLs and quoted strings are lifted out
 * before any rule runs and restored verbatim afterwards. A final verification
 * step falls back to the original text if anything critical went missing, or
 * if the result is not actually shorter.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PTORules = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Private-use characters used as internal markers.
  const PH_OPEN = "";
  const PH_CLOSE = "";
  const CAP_MARK = "";

  // ----------------------------------------------------------------
  // Token estimate (approximation of a BPE tokenizer)
  // ----------------------------------------------------------------

  function estimateTokens(text) {
    const s = (text || "").trim();
    if (!s) return 0;

    let tokens = 0;
    const parts = s.match(/[\p{L}]+|\p{N}+|[^\s\p{L}\p{N}]/gu) || [];

    for (const part of parts) {
      if (/^\p{L}/u.test(part)) {
        tokens += Math.max(1, Math.ceil(part.length / 5));
      } else if (/^\p{N}/u.test(part)) {
        tokens += Math.ceil(part.length / 3);
      } else {
        tokens += 1;
      }
    }

    // Line breaks are tokens too.
    tokens += (s.match(/\n/g) || []).length;
    return tokens;
  }

  // ----------------------------------------------------------------
  // Protection: lift out content that must never be modified
  // ----------------------------------------------------------------

  function protect(text) {
    const store = [];
    const index = new Map();

    const lift = (value) => {
      let id = index.get(value);
      if (id === undefined) {
        id = store.length;
        store.push(value);
        index.set(value, id);
      }
      return PH_OPEN + id + PH_CLOSE;
    };

    let out = text;

    // Fenced code blocks (also an unterminated fence at end of text).
    out = out.replace(/```[\s\S]*?(?:```|$)/g, lift);
    // Inline code.
    out = out.replace(/`[^`\n]+`/g, lift);
    // URLs (keep trailing sentence punctuation outside the URL).
    out = out.replace(/https?:\/\/[^\s<>"'`-]+/gi, (match) => {
      const m = match.match(/[.,;:!?)\]]+$/);
      const trail = m ? m[0] : "";
      const url = trail ? match.slice(0, -trail.length) : match;
      return lift(url) + trail;
    });
    // Quoted strings must stay verbatim.
    out = out.replace(/"[^"\n]{1,300}"|“[^”\n]{1,300}”/g, lift);

    return { text: out, store };
  }

  function restore(text, store) {
    return text.replace(
      new RegExp(PH_OPEN + "(\\d+)" + PH_CLOSE, "g"),
      (_, id) => store[Number(id)]
    );
  }

  // ----------------------------------------------------------------
  // Rule data
  // ----------------------------------------------------------------

  const APOS = "['’]";

  // Conversational lead-ins and fillers (safe to delete outright).
  const FILLER_PATTERNS = [
    // greetings
    "(?:hey|hi|hello|hiya|howdy|greetings|good (?:morning|afternoon|evening))" +
      "(?:\\s+(?:there|everyone|team|ai|chatgpt|claude|gemini|assistant|bot))*",
    // polite request wrappers (require please/kindly so real questions stay)
    "(?:can|could|would|will) you (?:please|kindly)(?: help me(?: to)?)?",
    "i was wondering if you (?:could|can|would)(?: please)?",
    "i would appreciate it if you (?:could|would|can)(?: please)?",
    "i (?:would like|want|need|" + APOS + "d like|" + APOS + "d love) you to",
    "please kindly",
    "please",
    "kindly",
    // discourse fillers
    "basically",
    "actually",
    "literally",
    "honestly",
    "obviously",
    "essentially",
    "the thing is(?: that)?",
    "what i want is(?: for you to)?",
    "as i (?:mentioned|said)(?: before| earlier| above| previously)?",
  ];

  const FILLER_ALT = FILLER_PATTERNS.join("|");

  // Wordy phrase -> short equivalent.
  const VERBOSE_PHRASES = [
    ["in order to", "to"],
    ["so as to", "to"],
    ["due to the fact that", "because"],
    ["owing to the fact that", "because"],
    ["in spite of the fact that", "although"],
    ["despite the fact that", "although"],
    ["in the event that", "if"],
    ["at this point in time", "now"],
    ["at the present time", "now"],
    ["at the moment", "now"],
    ["in the near future", "soon"],
    ["with regard to", "about"],
    ["with regards to", "about"],
    ["with respect to", "about"],
    ["in regards to", "about"],
    ["in relation to", "about"],
    ["a number of", "several"],
    ["the majority of", "most"],
    ["a majority of", "most"],
    ["is able to", "can"],
    ["are able to", "can"],
    ["has the ability to", "can"],
    ["have the ability to", "can"],
    ["make use of", "use"],
    ["for the purpose of", "for"],
    ["each and every", "every"],
    ["first and foremost", "first"],
    ["prior to", "before"],
    ["subsequent to", "after"],
    ["whether or not", "whether"],
    ["it is important to note that", ""],
    ["it is worth noting that", ""],
    ["it should be noted that", ""],
    ["needless to say", ""],
  ];

  // Closing pleasantries (only removed at the very end of the prompt).
  const CLOSING_RE = new RegExp(
    "(^|[.!?\\n][ \\t]*)(?:thanks|thank you)(?: (?:so much|a lot|very much|in advance|again))*[.!, ]*$",
    "i"
  );

  // A sentence that is only a thank-you ("Thanks in advance!", "Thank you.").
  const THANKS_SENTENCE_RE =
    /(^|[.!?][ \t]+|\n[ \t]*)(?:thanks|thank you)(?: (?:so much|a lot|very much|in advance|again))*[.!][ \t]*/gi;

  // ----------------------------------------------------------------
  // Individual passes. Each returns the new text and a count of edits.
  // ----------------------------------------------------------------

  function normalizeWhitespace(text) {
    let count = 0;
    const bump = (m) => {
      count++;
      return m;
    };

    let out = text.replace(/\r\n?/g, "\n");
    out = out.replace(/[ \t]+$/gm, (m) => (bump(m), ""));
    out = out.replace(/(\S)[ \t]{2,}/g, (m, c) => (bump(m), c + " "));
    out = out.replace(/\n{3,}/g, (m) => (bump(m), "\n\n"));
    return { text: out.trim(), count };
  }

  function capitalizeMarked(text) {
    return text
      .replace(new RegExp(CAP_MARK + String.raw`([ \t]*)(\p{Ll})`, "gu"), (m, sp, ch) => sp + ch.toUpperCase())
      .split(CAP_MARK)
      .join("");
  }

  function removeFillers(text) {
    let count = 0;

    // Sentence-start occurrences: remove, then re-capitalise what follows.
    const startRe = new RegExp(
      String.raw`(^|[.!?][ \t]+|\n[ \t]*)(?:` + CAP_MARK + String.raw`)?(?:` + FILLER_ALT + String.raw`)\b[,!.]?[ \t]*`,
      "gi"
    );

    let out = text;
    for (let i = 0; i < 6; i++) {
      let changed = false;
      out = out.replace(startRe, (m, prefix) => {
        changed = true;
        count++;
        return prefix + CAP_MARK;
      });
      if (!changed) break;
    }

    // Mid-sentence occurrences: plain removal.
    const midRe = new RegExp(String.raw`\b(?:` + FILLER_ALT + String.raw`)\b,?[ \t]*`, "gi");
    out = out.replace(midRe, () => {
      count++;
      return "";
    });

    // "Thanks in advance!" style sentences anywhere in the text.
    out = out.replace(THANKS_SENTENCE_RE, (m, prefix) => {
      count++;
      return prefix + CAP_MARK;
    });

    // Closing pleasantries.
    out = out.replace(CLOSING_RE, (m, prefix) => {
      count++;
      return prefix;
    });

    return { text: capitalizeMarked(out), count };
  }

  function shortenPhrases(text) {
    let count = 0;
    let out = text;

    for (const [wordy, short] of VERBOSE_PHRASES) {
      const re = new RegExp(
        String.raw`(^|[.!?][ \t]+|\n[ \t]*)?(\b` +
          wordy.replace(/ /g, String.raw`\s+`) +
          String.raw`\b)[,]?[ \t]*`,
        "gi"
      );
      out = out.replace(re, (m, prefix, phrase) => {
        count++;
        prefix = prefix || "";
        const trailing = /[ \t]$/.test(m) ? " " : "";

        // Phrase removed entirely: re-capitalise if it opened a sentence.
        if (!short) return prefix + (prefix ? CAP_MARK : "");

        const rep = /^[A-Z]/.test(phrase) ? short[0].toUpperCase() + short.slice(1) : short;
        return prefix + rep + trailing;
      });
    }

    return { text: capitalizeMarked(out), count };
  }

  function tidyPunctuation(text) {
    return text
      .replace(/[ \t]+([,.;:!?])/g, "$1")
      .replace(/,{2,}/g, ",")
      .replace(/^[ \t]*[,;][ \t]*/gm, "")
      .replace(/([,;])[ \t]*([.!?])/g, "$2")
      .replace(/(\S)[ \t]{2,}/g, "$1 ")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function dedupeSentences(text) {
    let count = 0;
    const seen = new Set();
    const outLines = [];

    for (const line of text.split("\n")) {
      if (!line.trim()) {
        outLines.push(line);
        continue;
      }

      const indent = line.match(/^[ \t]*/)[0];
      const sentences = line.trim().split(/(?<=[.!?])\s+/);
      const kept = [];

      for (const sentence of sentences) {
        const words = sentence.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
        const terminal = /[.!?]$/.test(sentence) ? sentence.slice(-1) : "";
        const key = words.join(" ") + terminal;

        if (words.length >= 3 && seen.has(key)) {
          count++;
          continue;
        }
        seen.add(key);
        kept.push(sentence);
      }

      if (kept.length) outLines.push(indent + kept.join(" "));
    }

    return { text: outLines.join("\n"), count };
  }

  // ----------------------------------------------------------------
  // Verification: did anything critical disappear?
  // ----------------------------------------------------------------

  const NEGATION_RE =
    /\b(?:not|no|never|without|only|cannot|nor|neither|none|nothing|except|unless|must|avoid)\b|n['’]t\b/gi;

  function distinct(text, re) {
    return new Set((text.match(re) || []).map((s) => s.toLowerCase()));
  }

  // options.skipNegation: leave the negation check to the caller (the model
  // validator accepts equivalent wording; the rule engine never rewords).
  function verify(original, optimized, options) {
    const skipNegation = !!(options && options.skipNegation);
    const failures = [];

    const checks = [
      ["code block", /```[\s\S]*?(?:```|$)/g],
      ["inline code", /`[^`\n]+`/g],
      ["URL", /https?:\/\/[^\s<>"'`]+/gi],
      ["number", /\d+(?:[.,]\d+)*/g],
      ["negation/constraint", NEGATION_RE],
    ];

    for (const [label, re] of checks) {
      if (skipNegation && label === "negation/constraint") continue;
      const before = distinct(original, new RegExp(re.source, re.flags));
      const after = distinct(optimized, new RegExp(re.source, re.flags));
      for (const item of before) {
        if (!after.has(item)) failures.push(`${label} missing: ${item}`);
      }
    }

    return { passed: failures.length === 0, failures };
  }

  // ----------------------------------------------------------------
  // Public API
  // ----------------------------------------------------------------

  function unchanged(original, tokens, reason, extra) {
    return Object.assign(
      {
        optimized: original,
        originalTokens: tokens,
        optimizedTokens: tokens,
        tokensSaved: 0,
        reductionPercent: 0,
        changed: false,
        changes: [],
        reason,
      },
      extra || {}
    );
  }

  function optimize(input) {
    const original = String(input == null ? "" : input);
    const originalTokens = estimateTokens(original);

    if (!original.trim()) return unchanged(original, 0, "empty");

    // Markers collide with our internal placeholders: leave such text alone.
    if (/[-]/.test(original)) {
      return unchanged(original, originalTokens, "contains-reserved-characters");
    }

    const { text: protectedText, store } = protect(original);
    const changes = [];
    const record = (type, count) => {
      if (count > 0) changes.push({ type, count });
    };

    let text = protectedText;

    let r = normalizeWhitespace(text);
    text = r.text;
    record("whitespace", r.count);

    r = removeFillers(text);
    text = r.text;
    record("filler", r.count);

    r = shortenPhrases(text);
    text = r.text;
    record("verbose-phrase", r.count);

    r = dedupeSentences(text);
    text = r.text;
    record("duplicate-sentence", r.count);

    text = tidyPunctuation(text);

    const optimized = restore(text, store).trim();

    if (!optimized) return unchanged(original, originalTokens, "empty-result");

    const optimizedTokens = estimateTokens(optimized);

    if (optimizedTokens >= originalTokens) {
      return unchanged(original, originalTokens, "no-reduction");
    }

    const check = verify(original, optimized);
    if (!check.passed) {
      return unchanged(original, originalTokens, "verification-failed", {
        failures: check.failures,
      });
    }

    const tokensSaved = originalTokens - optimizedTokens;

    return {
      optimized,
      originalTokens,
      optimizedTokens,
      tokensSaved,
      reductionPercent: Math.round((tokensSaved / originalTokens) * 1000) / 10,
      changed: true,
      changes,
      reason: "ok",
    };
  }

  return { optimize, estimateTokens, verify };
});

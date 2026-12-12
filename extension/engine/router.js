/*
 * Prompt Token Optimizer - engine router.
 *
 * "rules"  (default): deterministic rule-based engine only.
 * "ollama" (opt-in) : ask the local model, validate its answer, and fall back
 *                     to the rule-based result whenever Ollama is unavailable
 *                     or its rewrite is unsafe or not shorter.
 *
 * Always resolves with a result object; it never throws for engine problems.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./rules.js"),
      require("./validate.js"),
      require("./ollama.js")
    );
  } else {
    root.PTORouter = factory(root.PTORules, root.PTOValidate, root.PTOOllama);
  }
})(typeof self !== "undefined" ? self : this, function (rules, validator, ollama) {
  "use strict";

  const DEFAULTS = {
    engine: "rules", // "rules" | "ollama"
    ollamaUrl: ollama.DEFAULT_URL,
    ollamaModel: ollama.DEFAULT_MODEL,
    targetReduction: 20, // percent; below this, try the aggressive pass
    semanticCheck: false, // extra model call to confirm meaning is kept
    minLlmTokens: 25, // prompts shorter than this skip the model
  };

  // Plain-language version of a validation failure.
  function describe(failure) {
    let m;
    if ((m = /^number missing: (.+)$/.exec(failure))) return `it dropped the number ${m[1]}`;
    if ((m = /^URL missing: (.+)$/.exec(failure))) return `it dropped the link ${m[1]}`;
    if (/^code block missing/.test(failure)) return "it changed a code block";
    if (/^inline code missing/.test(failure)) return "it changed some code";
    if ((m = /^identifier missing: (.+)$/.exec(failure))) return `it dropped "${m[1]}"`;
    if ((m = /^constraint missing: (.+)$/.exec(failure))) return `it dropped a restriction: ${m[1]}`;
    if ((m = /^added content not in original: (.+)$/.exec(failure))) {
      return `it added ideas that were not in your prompt (${m[1]})`;
    }
    if (failure === "not shorter than original") return "it was not shorter";
    if (/^semantic check/.test(failure)) return "it may have changed your meaning";
    return failure;
  }

  function summarize(failures) {
    const unique = [...new Set(failures.map(describe))];
    const shown = unique.slice(0, 2).join("; ");
    return unique.length > 2 ? `${shown}; and ${unique.length - 2} more` : shown;
  }

  function shape(base, extra) {
    return Object.assign(
      {
        optimized: base.optimized,
        originalTokens: base.originalTokens,
        optimizedTokens: base.optimizedTokens,
        tokensSaved: base.tokensSaved,
        reductionPercent: base.reductionPercent,
        changed: base.changed,
        changes: base.changes || [],
        reason: base.reason,
        engine: "rules",
        model: null,
        requestedEngine: "rules",
        fallback: null,
      },
      extra || {}
    );
  }

  function fromCandidate(original, originalTokens, text, model, requestedEngine, fallback) {
    const optimizedTokens = rules.estimateTokens(text);
    const tokensSaved = originalTokens - optimizedTokens;
    return {
      optimized: text,
      originalTokens,
      optimizedTokens,
      tokensSaved,
      reductionPercent: Math.round((tokensSaved / originalTokens) * 1000) / 10,
      changed: true,
      changes: [],
      reason: "ok",
      engine: "ollama",
      model,
      requestedEngine,
      fallback,
    };
  }

  // The shortest reviewable rewrite that is shorter than `limitTokens`.
  function bestReviewable(candidates, originalTokens, limitTokens, model) {
    let pick = null;
    for (const c of candidates) {
      const tokens = rules.estimateTokens(c.text);
      if (tokens >= limitTokens || tokens >= originalTokens) continue;
      if (!pick || tokens < pick.optimizedTokens) {
        const saved = originalTokens - tokens;
        pick = {
          text: c.text,
          optimizedTokens: tokens,
          tokensSaved: saved,
          reductionPercent: Math.round((saved / originalTokens) * 1000) / 10,
          model,
          warning: `This version is shorter but ${summarize(c.failures)}. Check it before using it.`,
        };
      }
    }
    return pick;
  }

  async function optimize(prompt, settings, deps) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    const fetchFn = deps && deps.fetch;
    const original = String(prompt == null ? "" : prompt);

    const rulesResult = rules.optimize(original);

    if (s.engine !== "ollama") {
      return shape(rulesResult);
    }

    const originalTokens = rulesResult.originalTokens;

    // Nothing worth sending to a model.
    if (originalTokens < s.minLlmTokens) {
      return shape(rulesResult, {
        requestedEngine: "ollama",
        fallback: { code: "too_short", message: "Prompt is already short; the model was not used." },
      });
    }

    const opts = { baseUrl: s.ollamaUrl, model: s.ollamaModel, fetch: fetchFn };

    let best = null; // best validated model rewrite
    let fallback = null;
    const rejected = [];
    // Rewrites rejected ONLY for dropping a restriction (e.g. a "not"). They
    // are never used automatically; the user may review one.
    const reviewable = [];

    const tryPass = async (aggressive) => {
      const text = await ollama.compress(original, Object.assign({ aggressive }, opts));
      const check = validator.validate(original, text);
      if (!check.passed) {
        rejected.push(...check.failures);
        if (check.failures.every((f) => /^constraint missing: /.test(f))) {
          reviewable.push({ text, failures: check.failures });
        }
        return;
      }
      if (!best || rules.estimateTokens(text) < rules.estimateTokens(best)) best = text;
    };

    const reduction = () =>
      best ? ((originalTokens - rules.estimateTokens(best)) / originalTokens) * 100 : 0;

    try {
      await tryPass(false);

      if (reduction() < s.targetReduction) {
        await tryPass(true);
      }

      if (best && s.semanticCheck) {
        const same = await ollama.judge(original, best, opts);
        if (!same) {
          rejected.push("semantic check: meaning may have changed");
          best = null;
        }
      }
    } catch (error) {
      if (error instanceof ollama.OllamaError) {
        // Any validated rewrite we already have is still used below.
        fallback = { code: error.code, message: error.message };
      } else {
        fallback = { code: "internal_error", message: String(error && error.message) };
      }
    }

    if (!fallback && !best && rejected.length) {
      fallback = {
        code: "llm_rejected",
        message: `The model's rewrite was not used: ${summarize(rejected)}.`,
      };
    }

    // Pick the shortest safe candidate: model rewrite vs. rule-based result.
    const rulesTokens = rulesResult.changed ? rulesResult.optimizedTokens : originalTokens;
    const bestTokens = best ? rules.estimateTokens(best) : Infinity;

    // A shorter rewrite that only failed the restriction check can be offered
    // for review, but only if it beats what we are about to return.
    const finalTokens = best && bestTokens < rulesTokens ? bestTokens : rulesTokens;
    const suggestion = bestReviewable(reviewable, originalTokens, finalTokens, s.ollamaModel);
    const extra = suggestion ? { suggestion } : null;

    if (best && bestTokens < rulesTokens) {
      return Object.assign(
        fromCandidate(original, originalTokens, best, s.ollamaModel, "ollama", fallback),
        extra
      );
    }

    return shape(rulesResult, Object.assign({
      requestedEngine: "ollama",
      fallback:
        fallback ||
        (best
          ? { code: "rules_shorter", message: "Rule-based result was already shorter." }
          : { code: "no_model_gain", message: "The model found nothing more to remove." }),
    }, extra));
  }

  return { DEFAULTS, optimize };
});

/*
 * Prompt Token Optimizer - Ollama client.
 *
 * Talks to a local Ollama server directly from the extension. Every function
 * takes an injectable `fetch` so it can be tested without a real server.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./rules.js"));
  } else {
    root.PTOOllama = factory(root.PTORules);
  }
})(typeof self !== "undefined" ? self : this, function (rules) {
  "use strict";

  const DEFAULT_URL = "http://127.0.0.1:11434";
  const DEFAULT_MODEL = "qwen2.5:3b";

  const RULES_BLOCK = `Rules:
- Keep every requirement, constraint, number, name, URL, file name, acronym and technical term.
- Keep every negation (not, never, only, without, must not).
- Copy code blocks and quoted text exactly.
- Never invent tasks, topics, people or details that are not in the prompt.
- Do NOT carry out the prompt or answer it. If it asks for a rewrite or review of a document, keep it as that request.
- Do NOT explain your changes.
- Keep the same language and point of view (an instruction stays an instruction).
- Output ONLY the shortened prompt, nothing else.`;

  const SYSTEM_NORMAL = `You shorten prompts. The user message holds a prompt between <prompt> and </prompt>. Rewrite it so it uses fewer words and tokens but means exactly the same.
Remove greetings, filler, repetition and wordy phrasing. Use short, direct sentences.

${RULES_BLOCK}`;

  const SYSTEM_AGGRESSIVE = `You shorten prompts as much as safely possible. The user message holds a prompt between <prompt> and </prompt>.
Rewrite it in a compact, direct style: merge related requirements, drop politeness and background that does not change the task, and aim for at least 40% fewer words.

${RULES_BLOCK}`;

  const SYSTEM_JUDGE = `You compare two prompts. Prompt A is the original. Prompt B is a shortened version.
Answer YES only if B asks for exactly the same task and keeps every requirement and constraint from A. Otherwise answer NO.
Reply with one word: YES or NO.`;

  class OllamaError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "OllamaError";
      this.code = code;
    }
  }

  const trimUrl = (url) => String(url || DEFAULT_URL).replace(/\/+$/, "");

  async function request(fetchFn, url, init, timeoutMs, model) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      response = await fetchFn(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw new OllamaError(
          "ollama_timeout",
          `Ollama did not answer within ${Math.round(timeoutMs / 1000)} seconds.`
        );
      }
      throw new OllamaError(
        "ollama_offline",
        "Cannot reach Ollama. Make sure it is running."
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.ok) return response;

    let detail = "";
    try {
      const body = await response.json();
      detail = body && body.error ? String(body.error) : "";
    } catch (_) {
      /* ignore */
    }

    if (response.status === 403) {
      throw new OllamaError(
        "ollama_origin_blocked",
        "Ollama blocked the extension. Set OLLAMA_ORIGINS=chrome-extension://* and restart Ollama."
      );
    }
    if (response.status === 404) {
      throw new OllamaError(
        "model_missing",
        `Model not found. Run: ollama pull ${model || DEFAULT_MODEL}`
      );
    }
    throw new OllamaError(
      "ollama_error",
      `Ollama returned an error (${response.status})${detail ? ": " + detail : ""}.`
    );
  }

  async function listModels({ baseUrl, fetch: fetchFn, timeoutMs = 3000 }) {
    const response = await request(fetchFn, `${trimUrl(baseUrl)}/api/tags`, { method: "GET" }, timeoutMs);
    const data = await response.json();
    return (data.models || []).map((m) => m.name).filter(Boolean);
  }

  // Remove things small models like to add around the answer.
  function cleanModelOutput(raw, original) {
    let text = String(raw || "");

    text = text.replace(/<think>[\s\S]*?<\/think>/gi, "");
    text = text.replace(/<\/?prompt>/gi, "").trim();

    // Label such as "Optimized prompt:" at the start.
    text = text.replace(
      /^(?:here(?: is|'s) the )?(?:optimi[sz]ed|shortened|compressed|rewritten|compact)(?: version of the)?(?: prompt)?\s*:\s*/i,
      ""
    );

    // Whole answer wrapped in one code fence the original did not have.
    const fenced = text.match(/^```[\w-]*\n([\s\S]*?)\n```$/);
    if (fenced && !/```/.test(original)) text = fenced[1].trim();

    // Whole answer wrapped in quotes the original did not have.
    const quoted = text.match(/^(["\u201C])([\s\S]*)(["\u201D])$/);
    if (quoted && !/^["\u201C]/.test(original.trim())) text = quoted[2].trim();

    return text.trim();
  }

  async function compress(prompt, options) {
    const {
      baseUrl,
      model = DEFAULT_MODEL,
      aggressive = false,
      timeoutMs = 120000,
      fetch: fetchFn,
    } = options;

    const tokens = rules.estimateTokens(prompt);

    const body = {
      model,
      system: aggressive ? SYSTEM_AGGRESSIVE : SYSTEM_NORMAL,
      prompt: `<prompt>\n${prompt}\n</prompt>`,
      stream: false,
      options: {
        temperature: 0.1,
        top_p: 0.9,
        // Make room for long prompts so the model never sees a truncated one.
        num_ctx: Math.min(16384, Math.max(4096, Math.ceil(tokens * 2.5) + 1024)),
        // Cap the rewrite so the model cannot ramble.
        num_predict: Math.ceil(tokens * 1.3) + 64,
      },
    };

    const response = await request(
      fetchFn,
      `${trimUrl(baseUrl)}/api/generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      timeoutMs,
      model
    );

    const data = await response.json();
    const cleaned = cleanModelOutput(data && data.response, prompt);

    if (!cleaned) {
      throw new OllamaError("empty_response", "The model returned an empty answer.");
    }
    return cleaned;
  }

  // Optional second opinion: does B keep everything from A?
  async function judge(original, candidate, options) {
    const { baseUrl, model = DEFAULT_MODEL, timeoutMs = 60000, fetch: fetchFn } = options;

    const response = await request(
      fetchFn,
      `${trimUrl(baseUrl)}/api/generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          system: SYSTEM_JUDGE,
          prompt: `Prompt A:\n${original}\n\nPrompt B:\n${candidate}\n\nAnswer:`,
          stream: false,
          options: { temperature: 0, num_predict: 4 },
        }),
      },
      timeoutMs,
      model
    );

    const data = await response.json();
    return /^\s*yes\b/i.test((data && data.response) || "");
  }

  // Health check used by the popup.
  async function checkStatus({ baseUrl, model = DEFAULT_MODEL, fetch: fetchFn }) {
    try {
      const models = await listModels({ baseUrl, fetch: fetchFn });
      const found = models.some((name) => name === model || name.startsWith(model + ":"));
      if (!found) {
        return {
          ok: false,
          code: "model_missing",
          message: `Model not installed. Run: ollama pull ${model}`,
          models,
        };
      }
      return { ok: true, code: "ok", message: "Ollama ready", models };
    } catch (error) {
      return {
        ok: false,
        code: error.code || "ollama_error",
        message: error.message,
        models: [],
      };
    }
  }

  return {
    DEFAULT_URL,
    DEFAULT_MODEL,
    OllamaError,
    compress,
    judge,
    listModels,
    checkStatus,
    cleanModelOutput,
  };
});

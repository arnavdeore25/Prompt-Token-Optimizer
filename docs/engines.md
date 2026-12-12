# Engines

The extension has two ways to shorten a prompt. You choose one in Settings. This page compares them and lists the exact limits and checks each one uses.

## At a glance

| | **Rule-based** (default) | **Ollama** (opt-in) |
|---|---|---|
| Needs setup | No | Yes: install Ollama, download a model, allow the extension (see [Ollama setup](ollama-setup.md)) |
| Speed | Instant | A few seconds to over a minute, depending on your computer and model |
| Typical savings | Small to moderate, only on prompts with filler or repetition | Can be larger, since it rewrites sentences |
| Risk of changing meaning | Very low: it only deletes or swaps known phrases | Higher: a model can drop or invent details, so every result is checked |
| Works offline | Yes | Yes (the model runs on your computer) |
| Data leaves your computer | Never | Never: only sent to `127.0.0.1` / `localhost` |
| If it fails | Returns the original | Falls back to the rule-based result |

**Even in Ollama mode, the rule-based engine always runs too.** The final answer is whichever safe candidate is shortest.

## Rule-based engine

File: `extension/engine/rules.js`.

What it does, in order:

1. **Protects** code blocks, inline code, URLs and quoted text by replacing them with placeholders, then restores them at the end.
2. **Removes filler**: greetings, polite openers, thank-you sentences, hedges and closing lines.
3. **Shortens wordy phrases** using a fixed list.
4. **Removes repeated sentences.**
5. **Verifies** the result with `verify()`:
   - every code block, inline code, URL and number from the original is still present,
   - the result is actually shorter.
   If either fails, the original text is returned.

Good for: polite or chatty prompts, prompts with repeated instructions.
Not good for: prompts already written directly. It cannot rephrase, so it may save nothing.

Known quirk: a prompt like "Can you please read X?" can keep its question mark after the polite wrapper is removed.

## Ollama engine

Files: `extension/engine/ollama.js` (talking to Ollama), `extension/engine/validate.js` (checking), `extension/engine/router.js` (deciding).

### Requests

- Endpoint: `POST /api/generate`, non-streaming.
- Low randomness (`temperature` 0.1) so results are repeatable.
- Output length is capped relative to the prompt size (`num_predict`), and the context size is set from the prompt size (`num_ctx`, between 4096 and 16384), so a long prompt is not silently cut off.
- Timeouts: 120 s for a rewrite, 60 s for the meaning check, 3 s for listing models.
- Model output is cleaned (extra labels, quote marks and wrapper text removed) before it is judged.

### Passes

1. **Normal pass:** a gentle rewrite that keeps all details.
2. **Aggressive pass:** run only if the normal pass saved less than the **target reduction** (default 20%). It asks for a tighter rewrite.
3. **Meaning check** (optional): the model is asked whether the original and shorter version mean the same, answering only YES or NO. Turned on by the "semantic check" setting. It is off by default because it is an extra model call.

Prompts under **25 tokens** skip the model entirely.

### Validation

A model rewrite is only a candidate if it passes all of these:

| Check | Meaning |
|---|---|
| Critical items | All code, links and numbers from the original are present |
| Names | Identifiers, acronyms and file names are kept |
| Constraints | Restrictions like "not", "only", "except/unless", "must" are kept; equivalent wording is accepted (for example "undetectable" for "not detectable") |
| Novelty | No more than 30% of the rewrite's words may be new words that were not in the original |
| Shorter | It must use fewer tokens than the original |

When a check fails the rewrite is thrown away and the reason is kept so the window can explain it.

### Reviewing a rewrite that dropped a restriction

Sometimes a rewrite is good but is rejected only because a restriction word ("not", "only", "must", "except") is missing. For example, "mention the lid, not the plastic cap" is a mid-sentence correction, and a model may reasonably drop it. The validator cannot tell a correction from a real rule such as "use tabs, not spaces", so by default it plays safe.

In that case the router keeps the rewrite as a **suggestion**, never used automatically. The window then shows an extra button, **Review a shorter version** (in the ⚡ window: **Review the shorter version**). Clicking it shows that rewrite with a warning saying which kind of restriction is missing. You read it and choose to send or use it, or go back.

A rewrite is offered for review only if **all** of these hold:

- its only problem is a missing restriction (a dropped number, link, code, name, or too many new words still means it is thrown away);
- it is shorter than what would otherwise be returned;
- no meaning-check ("semantic check") rejected it.

Statistics count a reviewed rewrite only when you actually use it, like any other.

### Choosing the result

The router compares the model's valid rewrite with the rule-based result and returns the shorter. If the model result is not used, the window shows why. The reasons, in plain terms:

| Reason | Meaning |
|---|---|
| Ollama offline | Nothing is answering at the address in Settings |
| Origin blocked | Ollama refused the extension; see [Ollama setup](ollama-setup.md) |
| Model missing | The model name is not downloaded |
| Timed out | The model took too long |
| Empty response | The model returned nothing |
| Rewrite rejected | It failed a validation check (the message names which one). If it only dropped a restriction, you can review it |
| Too short | The prompt was under 25 tokens |
| Rules were shorter | The model's rewrite was valid but longer than the rule-based result |
| No gain | The model could not make it shorter |

## Which model should I use?

- **`qwen2.5:3b`** is the default: small and fast, fine on most laptops. On long or messy prompts it may garble details, and validation will reject those rewrites.
- A larger model such as **`llama3.1:8b`** follows instructions better and gets rejected less often, at the cost of speed and memory.

If you see many "Rewrite rejected" messages, try a larger model before changing anything else.

## Which engine should I pick?

- Want something that just works and never risks your meaning: stay on **Rule-based**.
- Write long, wordy prompts and are comfortable running Ollama: use **Ollama**. You still keep the safety net of the rule-based result.

# Settings

Open the settings page from the popup (click the extension icon, then the settings link), or from `chrome://extensions` → Prompt Token Optimizer → **Details** → **Extension options**. It opens in a normal tab.

Changes take effect after you click **Save**. Open chat tabs pick them up without a reload.

![The settings page](images/settings.png)

The popup (click the extension icon) shows your statistics and the most-used settings:

![The popup](images/popup.png)

The Ollama section is greyed out while the engine is set to Rule-based, as above.

## Engine

| Setting | Default | Notes |
|---|---|---|
| **Rule-based** | selected | Instant, offline, no setup |
| **Local model via Ollama** | | Better on wordy prompts, slower (roughly 5 to 30 seconds). Needs Ollama; see [Ollama setup](ollama-setup.md). Compared in [Engines](engines.md) |

## Ollama

Only used when the engine is set to Ollama.

| Setting | Default | Rules |
|---|---|---|
| **Ollama address** | `http://127.0.0.1:11434` | Must be `http://127.0.0.1` or `http://localhost`, with an optional port up to 65535. Anything else is refused, so prompts can never be sent to another machine. A trailing `/` is removed |
| **Model** | `qwen2.5:3b` | Cannot be empty. The box suggests models found on your Ollama after a successful test |
| **Test connection** | | Checks the address and model typed in the form, before you save. Reports one of: working, Ollama not running, access blocked, model not downloaded |
| **Target reduction (%)** | 20 | Whole number from 0 to 90. If the first rewrite saves less than this, the model tries a stronger second one |
| **Double-check meaning with the model** | off | After a rewrite, asks the model whether every requirement is kept. Safer, slower, one extra call |

## Before sending

| Setting | Default | Rules |
|---|---|---|
| **Ask before sending long prompts** | on | Turns the send gate on or off. The ⚡ Optimize button works either way |
| **Only for prompts longer than (tokens)** | 100 | Whole number, 1 or more. Prompts below this are never interrupted |

## Websites

One switch per site: ChatGPT, Claude and Gemini, all on by default. Switching a site off disables both the ⚡ button and the send gate there.

## Statistics

| Number | Meaning |
|---|---|
| **Prompts shortened** | How many times you used a shorter prompt |
| **Tokens saved** | Estimated tokens saved in total |
| **Average reduction** | Total saved divided by total original tokens |

A prompt is counted only when you send, insert or copy the shorter version. **Reset statistics** sets everything back to zero.

## Buttons

- **Save** checks every field. Invalid ones show a message under the field and nothing is saved until they are fixed.
- **Restore defaults** puts the form back to the values above. Click **Save** afterwards to keep them.

## Where settings are stored

In `chrome.storage.local` under the key `settings`, on your computer only. They are not synced to your Google account. Missing, old or hand-edited values are replaced by defaults when loaded, so a bad value cannot break the extension.

## Quick reference

```json
{
  "engine": "rules",
  "ollamaUrl": "http://127.0.0.1:11434",
  "ollamaModel": "qwen2.5:3b",
  "targetReduction": 20,
  "semanticCheck": false,
  "interceptEnabled": true,
  "interceptMinTokens": 100,
  "sites": { "chatgpt": true, "claude": true, "gemini": true }
}
```

Two values are not user settings: prompts under 25 tokens skip the model, and a rewrite may contain at most 30% new words. They are constants in `extension/engine/router.js` and `extension/engine/validate.js`.

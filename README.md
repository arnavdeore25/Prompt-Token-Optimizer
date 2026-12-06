# Prompt Token Optimizer

Prompt Token Optimizer is a Manifest V3 Chrome extension that shortens prompts before you send them to an AI website, so you use fewer tokens. The meaning stays the same; the filler goes away.

Everything runs on your machine. There is no backend and no cloud service.

## Two engines

| Engine | Setup | What it does |
|---|---|---|
| **Rule-based** (default) | None | Removes greetings, filler, "can you please" style wrappers, repeated sentences and wordy phrases. Instant and fully offline. |
| **Local model via Ollama** (opt-in) | Install Ollama | Asks a model on your computer to rewrite the prompt. Better on rambling prompts, but slower. |

Both engines are conservative. A result is only used when it is shorter **and** still contains every code block, URL, number, negation (not, never, only, without), file name and acronym from your original. If anything is lost, you get the original text back. If Ollama is off or its rewrite is unsafe, the extension falls back to the rule-based result and tells you why.

## Supported sites

- https://chatgpt.com/ and https://chat.openai.com/
- https://claude.ai/
- https://gemini.google.com/

## Install the extension

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension` folder.

## Use it

1. Open a supported site and type or paste a prompt.
2. Click the floating **⚡ Optimize** button.
3. Review the original and optimized text with token counts.
4. Click **Copy optimized** or **Use optimized prompt**.

The popup shows engine status and your total token savings (stored in `chrome.storage.local`).

## Optional: use a local model (Ollama)

1. Install [Ollama](https://ollama.com/) and pull a model:
   ```powershell
   ollama pull qwen2.5:3b
   ```
2. Allow the extension to talk to Ollama (one time), then **fully quit and restart Ollama**:
   ```powershell
   setx OLLAMA_ORIGINS "chrome-extension://*"
   ```
   Check it worked (should print `200`):
   ```powershell
   curl.exe -s -o NUL -w "%{http_code}" -H "Origin: chrome-extension://abc" http://127.0.0.1:11434/api/tags
   ```
3. Open the extension popup, set **Mode** to *Local model via Ollama*, and enter the model name. The status should turn green.

Larger models such as `llama3.1:8b` usually compress better than a 3B model, at the cost of speed.

### Troubleshooting

| Message | Fix |
|---|---|
| Ollama blocked the extension | Set `OLLAMA_ORIGINS` (step 2) and restart Ollama completely. |
| Cannot reach Ollama | Start Ollama (`ollama serve` or the Start menu app). |
| Model not found | Run `ollama pull <model>`. |
| Model rewrite was not used: … | The model dropped or invented something. The rule-based result is shown instead. |

## How it works

```text
AI site tab
  content.js        shows ⚡ Optimize and the result modal
  sites/*.js        one adapter per site: find the chat box, read and write its text
        │ message
  background.js     service worker
        │
  engine/router.js  picks the engine and falls back safely
        ├─ engine/rules.js     rule-based compressor + safety check
        ├─ engine/ollama.js    local model client
        └─ engine/validate.js  accepts or rejects a model rewrite
```

## Project structure

```text
Prompt-Token-Optimizer/
├── extension/
│   ├── engine/
│   │   ├── rules.js
│   │   ├── ollama.js
│   │   ├── validate.js
│   │   └── router.js
│   ├── sites/
│   │   ├── base.js
│   │   ├── chatgpt.js
│   │   ├── claude.js
│   │   └── gemini.js
│   ├── background.js
│   ├── content.js
│   ├── content.css
│   ├── popup.html / popup.js / popup.css
│   ├── manifest.json
│   └── icon16.png / icon32.png / icon48.png / icon128.png
├── tests/
│   ├── adapters.browser.test.js
│   ├── rules.test.js
│   └── router.test.js
└── README.md
```

## Adding another site

Create `extension/sites/<name>.js` that calls `PTOSites.register({ id, hosts, composerSelectors, sendSelectors })`, then add the file and the site's URL pattern to `extension/manifest.json`. Selectors are tried in order; the first one that finds a visible editor wins.

## Tests

Requires Node.js 18 or later. No dependencies.

```powershell
node --test tests/rules.test.js tests/router.test.js tests/adapters.browser.test.js
```

The Ollama tests use a fake server, so they run without Ollama installed. The adapter tests run in headless Chrome and are skipped if Chrome is not found (set `CHROME_PATH` to point at it).

## Limitations

- Token counts are estimates, not exact tokenizer output.
- Chat sites change their page layout from time to time. If **Use optimized prompt** cannot insert the text, the extension copies it to the clipboard so you can paste it with Ctrl+V.
- The rule-based engine cannot shorten prompts that are wordy without containing recognizable filler; use Ollama mode for those.

## Privacy

Prompts never leave your computer. The extension only contacts a local Ollama server at `127.0.0.1:11434`, and only when you enable Ollama mode.

## Author

Arnav Deore

# Prompt Token Optimizer

Prompt Token Optimizer is a Manifest V3 Chrome extension that shortens prompts before you send them to an AI website, so you use fewer tokens. The meaning stays the same; the filler goes away.

Everything runs on your machine. There is no backend and no cloud service.

![A prompt before and after shortening, with the removed words struck through](docs/images/send-gate-result.png)

## Documentation

Full documentation is in the [docs](docs/README.md) folder:

| Page | Covers |
|---|---|
| [How it works](docs/how-it-works.md) | One prompt from typing to sending |
| [Settings](docs/settings.md) | Every option, default and limit |
| [Ollama setup](docs/ollama-setup.md) | Install, allow the extension, troubleshoot |
| [Engines](docs/engines.md) | Rule-based vs Ollama and how results are checked |
| [Architecture](docs/architecture.md) | Components, data flow and diagrams |
| [Adding a site](docs/adding-a-site.md) | Support another chat website |
| [Testing](docs/testing.md) | Automated tests and manual checklists |
| [Privacy](docs/privacy.md) | What is read, stored and sent |
| [Limitations](docs/limitations.md) | What it cannot do and what is unverified |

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

### Automatic: when you send

1. Type or paste a prompt and press **Enter** (or click the send button).
2. If the prompt is longer than **100 tokens**, the send is held back and a window asks: **Optimize**, **Send original** or **Edit**.
3. **Optimize** shows the shorter prompt with removed words crossed out in red, plus the token savings.
4. Choose **Send shorter prompt**, **Send original**, or **Edit** (or press Esc) to go back and keep typing.

Shorter prompts are never interrupted. You can turn this off, or change the 100-token limit, on the settings page (or the popup, under **Before sending**). If anything goes wrong, your prompt is still sent as written.

### Manual: the ⚡ button

1. Click the floating **⚡ Optimize** button next to the chat box at any time.
2. Review the original and optimized text, then click **Copy optimized** or **Use optimized prompt**.

The popup shows engine status and your token savings. Statistics count a prompt only when you actually use the shorter version (send it, insert it, or copy it); opening the window and cancelling does not count.

## Settings

Click **All settings…** in the popup (or right-click the extension icon and choose **Options**):

- **Engine:** rule-based (default) or a local Ollama model.
- **Ollama:** address, model (with a list of installed models), **Test connection**, target reduction, and an optional extra meaning check.
- **Before sending:** turn the pop-up on or off and set the token limit.
- **Websites:** switch the extension off per site (ChatGPT, Claude, Gemini). Takes effect immediately, no page reload.
- **Statistics:** see and reset your totals.

The Ollama address must be on your own computer (`http://127.0.0.1:PORT` or `http://localhost:PORT`).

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
3. Open the extension popup (or the settings page), set the engine to *Local model via Ollama*, and enter the model name. On the settings page, **Test connection** checks that everything works.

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
  settings.js       all settings, their defaults and checks; statistics
  content.js        shows ⚡ Optimize and the result modal
  gate.js           holds back long sends and asks before sending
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
│   │   ├── diff.js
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
│   ├── gate.js
│   ├── settings.js
│   ├── ui.js
│   ├── options.html / options.js / options.css
│   ├── content.css
│   ├── popup.html / popup.js / popup.css
│   ├── manifest.json
│   └── icon16.png / icon32.png / icon48.png / icon128.png
├── tests/
│   ├── adapters.browser.test.js
│   ├── diff.test.js
│   ├── rules.test.js
│   ├── settings.test.js
│   └── router.test.js
├── docs/
│   ├── README.md              index of the documentation
│   ├── architecture.md, how-it-works.md, engines.md, settings.md
│   ├── ollama-setup.md, adding-a-site.md, privacy.md
│   ├── testing.md, limitations.md
│   └── images/                screenshots
└── README.md
```

## Adding another site

Create `extension/sites/<name>.js` that calls `PTOSites.register({ id, hosts, composerSelectors, sendSelectors })`, then add the file and the site's URL pattern to `extension/manifest.json` and the site to the list in `extension/settings.js`. Selectors are tried in order; the first one that finds a visible editor wins. Step-by-step guide: [Adding a site](docs/adding-a-site.md).

## Tests

Requires Node.js 18 or later. No dependencies.

```powershell
node --test
```

At the last run: 84 tests, all passing. See [Testing](docs/testing.md) for what each file covers and for manual checklists.

The Ollama tests use a fake server, so they run without Ollama installed. The adapter tests run in headless Chrome and are skipped if Chrome is not found (set `CHROME_PATH` to point at it).

## Limitations

- Token counts are estimates, not exact tokenizer output.
- Chat sites change their page layout from time to time. If **Use optimized prompt** cannot insert the text, the extension copies it to the clipboard so you can paste it with Ctrl+V.
- The rule-based engine cannot shorten prompts that are wordy without containing recognizable filler; use Ollama mode for those.
- The site adapters were tested on local pages with real ProseMirror and Quill editors, not on the live ChatGPT, Claude or Gemini sites.

More in [Limitations](docs/limitations.md).

## Privacy

Prompts never leave your computer. The extension only contacts a local Ollama server (`127.0.0.1` or `localhost`, default port 11434), and only when you enable Ollama mode. Prompt text is never stored; only your settings and four counters are. Details: [Privacy](docs/privacy.md).

## Author

Arnav Deore

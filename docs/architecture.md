# Architecture

This page explains how Prompt Token Optimizer is put together: which parts exist, where each one runs, and how a prompt travels through them.

> The diagrams use [Mermaid](https://mermaid.js.org/). GitHub draws them automatically. In VS Code, install a Mermaid preview extension to see them.

## In one paragraph

Prompt Token Optimizer is a Manifest V3 Chrome extension with no server of its own. A **content script** runs on the chat site, watches the send button and the Enter key, and asks a **background service worker** to shorten the prompt. The service worker runs a **rule-based engine** (always available) or, if you turn it on, asks a **local Ollama model** and checks the answer before using it. Everything stays on your computer.

## The big picture

```mermaid
flowchart LR
    subgraph Browser["Chrome"]
        subgraph Tab["Chat site tab (ChatGPT, Claude, Gemini)"]
            CS["Content scripts<br/>content.js, gate.js, sites/*"]
        end
        BG["Background service worker<br/>background.js + engine/*"]
        UI["Popup and Settings page"]
        ST[("chrome.storage.local<br/>settings, stats")]
    end
    OL["Ollama<br/>127.0.0.1:11434<br/>(optional)"]

    CS -- "OPTIMIZE_PROMPT" --> BG
    UI -- "ENGINE_STATUS, CHECK_OLLAMA" --> BG
    BG -- "HTTP, only in Ollama mode" --> OL
    CS <--> ST
    UI <--> ST
    BG --> ST
```

### Why the work happens in the background worker

- A page script cannot call `127.0.0.1` freely: the chat site's own security rules block it. The background worker can, because the manifest grants it permission for local addresses only.
- It keeps the shortening code out of the chat page, which the site could otherwise see or interfere with.

## Where each file runs

| Place | Files | Job |
|---|---|---|
| **Content scripts** (inside the chat page) | `settings.js`, `ui.js`, `sites/base.js`, `sites/chatgpt.js`, `sites/claude.js`, `sites/gemini.js`, `engine/rules.js`, `engine/diff.js`, `content.js`, `gate.js` | Find the chat box, show the ⚡ button and the "Shorten before sending?" window, hold back sends, write text back |
| **Background service worker** | `background.js`, `settings.js`, `engine/rules.js`, `engine/validate.js`, `engine/ollama.js`, `engine/router.js` | Decide which engine to use, call Ollama, validate results |
| **Popup** | `popup.html`, `popup.js`, `popup.css`, `settings.js` | Show engine status and savings, quick toggles |
| **Settings page** | `options.html`, `options.js`, `options.css`, `settings.js` | Full settings and statistics |

The content scripts load in the order listed in `manifest.json`. Each file adds one global name (for example `PTOSettings`, `PTOSites`, `PTORules`) that the files after it use.

## The modules

Every module is a small file that works two ways: as a global name in the browser, and with `require()` in Node so it can be unit-tested without a browser.

| Global name | File | Responsibility |
|---|---|---|
| `PTOSettings` | `settings.js` | Every setting, its default, validation, load and save, and the statistics counters. Used by all parts. |
| `PTOUI` | `ui.js` | Toast messages and turning technical errors into plain advice. |
| `PTOSites` | `sites/base.js` + one file per site | **Site adapters**: find the chat box, read and write its text, find the send button. |
| `PTORules` | `engine/rules.js` | The rule-based compressor and the safety check (`verify`). Also the token estimator. |
| `PTODiff` | `engine/diff.js` | Word-by-word comparison shown in the pop-up. |
| `PTOValidate` | `engine/validate.js` | Decides whether a model rewrite is safe to use. |
| `PTOOllama` | `engine/ollama.js` | Talks to Ollama: generate, list models, health check. |
| `PTORouter` | `engine/router.js` | Picks the engine, combines results, falls back safely. |

## What happens when you press Enter

```mermaid
sequenceDiagram
    actor U as You
    participant G as gate.js (in the page)
    participant B as Background worker
    participant R as Router
    participant O as Ollama (optional)
    participant S as Chat site

    U->>G: Press Enter or click send
    G->>G: Prompt long enough? (default 100 tokens)
    alt Short prompt, gate off, or site switched off
        G-->>S: Let the send through untouched
    else Long prompt
        G->>G: Hold the send back, show the window
        U->>G: Click Optimize
        G->>B: OPTIMIZE_PROMPT
        B->>R: optimize(prompt, settings)
        R->>R: Rule-based result
        opt Ollama mode and prompt is not tiny
            R->>O: Rewrite (normal, then stronger if needed)
            O-->>R: Rewrite
            R->>R: Validate the rewrite
        end
        R-->>B: Shortest safe result + why
        B-->>G: Result
        G->>U: Show differences and token savings
        U->>G: Send shorter prompt
        G->>S: Write text into the chat box, click the real send button
    end
```

Choosing **Send original** or **Edit** at any step also works: the first sends your text as it was, the second closes the window and returns you to the chat box.

## How the router decides

```mermaid
flowchart TD
    A["Prompt arrives"] --> B["Run rule-based engine"]
    B --> C{"Engine setting = Ollama<br/>and prompt at least 25 tokens?"}
    C -- "No" --> Z["Return rule-based result"]
    C -- "Yes" --> D["Ask the model: normal rewrite"]
    D -- "Ollama error" --> F["Remember the reason"]
    D --> E["Validate the rewrite"]
    E -- "Unsafe or not shorter" --> G["Throw it away, keep the reason"]
    E -- "Safe" --> H{"Saved less than the<br/>target reduction (20%)?"}
    H -- "Yes" --> I["Ask the model: stronger rewrite, validate it"]
    H -- "No" --> J
    I --> J{"Meaning check on?"}
    J -- "Yes" --> K["Ask the model: same meaning? YES or NO"]
    J -- "No" --> L
    K --> L["Pick the shortest safe candidate:<br/>model rewrite or rule-based result"]
    F --> L
    G --> L
    L --> M["Return result, and the reason if the model was not used"]
```

The router **never throws** for engine problems. It always returns something usable, plus a short explanation when the model could not be used.

## Safety rules the design follows

1. **Never block the user.** If any part of the send gate fails, the send goes through. Every window state offers **Send original** and **Edit**.
2. **Never use an unverified rewrite.** A rewrite must be shorter and must keep every code block, link, number, file name, acronym and restriction (for example "not", "only", "must"), without adding ideas that are not in your prompt.
3. **Always have a fallback.** If Ollama is off, slow, missing the model, or its answer fails checks, the rule-based result is used and the reason is shown.
4. **No loops.** When the extension sends on your behalf, a flag lets that one send pass the gate instead of catching it again.
5. **Local only.** The Ollama address must be `127.0.0.1` or `localhost`. Settings validation refuses anything else.

## Storage

Two keys in `chrome.storage.local`, both on your computer:

| Key | Contents |
|---|---|
| `settings` | Engine, Ollama address and model, target reduction, meaning check, send gate on/off and token limit, per-site switches |
| `stats` | Prompts shortened, tokens saved, total original and optimized tokens |

Statistics grow only when you actually use a shorter prompt (send it, insert it, or copy it).

## Messages between parts

| Message | From | To | Purpose |
|---|---|---|---|
| `OPTIMIZE_PROMPT` | content scripts | background | Shorten this prompt with the current settings |
| `ENGINE_STATUS` | popup | background | Is the chosen engine ready? |
| `CHECK_OLLAMA` | settings page | background | Test the address and model typed in the form, before saving |

## Adding things

- **A new chat site:** add a small adapter file. See [Adding a site](adding-a-site.md).
- **A new engine:** write a module that returns the same result shape as the router and add it to the router's choice.

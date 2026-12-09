# Privacy

**Short version:** Prompt Token Optimizer has no server, no account, no analytics and no tracking. Your prompts are processed on your own computer and are never sent to the developer or to any third party by this extension.

## What the extension reads

| What | When | Why |
|---|---|---|
| The text in the chat box | Only on ChatGPT, Claude and Gemini, when you press send on a long prompt or click ⚡ | To shorten it |

The extension does not read your conversation history, the model's answers, your account details, cookies, or any other site.

## Where your prompt goes

| Engine | Where the text is processed |
|---|---|
| **Rule-based** (default) | Inside the browser. Nothing is sent anywhere |
| **Ollama** (opt-in) | Sent to the Ollama program on your own computer at `127.0.0.1` or `localhost`. Ollama runs the model locally |

When you send a prompt (original or shorter), it goes to the chat site the way it normally would. That part is between you and that site, not this extension.

## What is stored

Stored in the browser's `chrome.storage.local`, on your computer only. It is not synced to your Google account and not uploaded.

| Key | Contents |
|---|---|
| `settings` | Your choices: engine, Ollama address and model, thresholds, site switches |
| `stats` | Four counters: prompts shortened, tokens saved, original tokens, shortened tokens |

**Prompt text is never stored.** Not the original, not the shortened version, not a history. Statistics are numbers only.

You can clear everything with **Reset statistics** in Settings, or by removing the extension.

## Network access, exactly

- The manifest requests access only to `http://127.0.0.1/*` and `http://localhost/*`, which is your own machine.
- The only network call in the code is the background worker's request to your local Ollama, and it happens only when you choose the Ollama engine (or press **Test connection**).
- Settings refuse any Ollama address other than `127.0.0.1` or `localhost`, so a mistyped or malicious setting cannot point the extension at another computer.
- No remote code is loaded. All scripts are inside the extension package.

You can check these claims: search the `extension/` folder for `fetch(`. It appears once, in `extension/background.js`.

## Permissions explained

| Permission | Why it is needed |
|---|---|
| `storage` | Save your settings and statistics |
| Access to `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com` | Show the Optimize window and read/write the chat box on those sites only |
| Access to `127.0.0.1` and `localhost` | Talk to Ollama on your computer |

The extension does not ask for tabs, history, cookies, bookmarks, downloads, or access to all websites.

## Ollama and your data

Ollama is separate software. The extension asks it to run on your computer, and by default Ollama does not send prompts elsewhere. Its own privacy behavior is described by its documentation. If you set `OLLAMA_HOST` to expose Ollama to your network, that is your choice and outside this extension. See [Ollama setup](ollama-setup.md).

## Children, accounts, payments

The extension has no accounts, no payments and collects no personal information.

## Changes

If a future version changes any of the above (for example by adding an online engine), this page and the version notes will say so before it ships, and such a feature would be off by default.

## Questions

Open an issue on the project's GitHub repository.

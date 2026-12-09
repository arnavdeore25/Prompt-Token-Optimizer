# Testing

There are two kinds of testing: **automated tests** in the repository, and **manual checks** you do in Chrome. This page covers both, and says plainly what is not covered.

## Automated tests

Requires [Node.js](https://nodejs.org/) 18 or newer. There is nothing to install: the tests use Node's built-in test runner and the project has no dependencies.

From the project folder:

```powershell
node --test
```

Last run: **75 tests, 75 passing, 0 failing** (about 6 seconds).

Run one file:

```powershell
node --test tests/rules.test.js
```

### What each file covers

| File | Covers |
|---|---|
| `tests/rules.test.js` | The rule-based engine: filler and greeting removal, wordy phrases, repeated sentences, protection of code, links, quotes and numbers, fallback to the original, and `verify()` |
| `tests/router.test.js` | The router and validator with a fake Ollama: picking the shortest valid candidate, every fallback reason, the aggressive pass, the meaning check, model output cleaning, constraint checks with equivalent wording, the novelty check, and plain-language messages |
| `tests/diff.test.js` | The word-by-word comparison shown in the window |
| `tests/settings.test.js` | Defaults, normalization of bad stored values, validation messages, local-only Ollama address, site switches, statistics and `friendlyError` |
| `tests/adapters.browser.test.js` | The real site adapter code (`extension/sites/*.js`) in headless Chrome against small fixture pages: finding the chat box, reading, writing, and send-button matching |

The Ollama tests never contact a real Ollama. A fake stands in, so the tests are fast and repeatable.

### Browser tests

`adapters.browser.test.js` needs Chrome. It looks for it in the usual install paths on Windows, macOS and Linux, or at the path in the `CHROME_PATH` environment variable:

```powershell
$env:CHROME_PATH = "C:\path\to\chrome.exe"
node --test
```

If Chrome is not found, those tests are **skipped**, not failed.

## Manual checks

Use these after changing the extension, or before a release. Load the extension first:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder.
3. After any code change, click the reload icon on the extension, then **reload the chat tab**. A tab opened before the reload keeps the old scripts, and the extension then shows "Refresh this page".

### Checklist, rule-based engine

| # | Do this | Expect |
|---|---|---|
| 1 | Open ChatGPT, type a long, polite prompt (over 100 tokens), press Enter | The window appears instead of sending |
| 2 | Click **Optimize** | A shorter prompt, differences shown, token savings shown |
| 3 | Click **Send the shorter prompt** | The chat box holds the shorter text and it is sent |
| 4 | Repeat, then click **Send original** | The original is sent unchanged |
| 5 | Repeat, then click **Edit** | The window closes; nothing is sent |
| 6 | Type a short prompt and press Enter | Sent normally, no window |
| 7 | Click the ⚡ button with a short prompt | The window opens for that prompt |
| 8 | Paste a prompt with a code block, a link and a number | All three are unchanged in the result |
| 9 | Repeat steps 1 to 3 on Claude and Gemini | Same behavior |

### Checklist, settings

| # | Do this | Expect |
|---|---|---|
| 1 | Change the minimum length to 20 and save | Shorter prompts now trigger the window |
| 2 | Turn off "Ask before sending long prompts" | No window on Enter; ⚡ still works |
| 3 | Switch a site off | No ⚡ button and no window on that site |
| 4 | Type an address like `http://example.com` | A message under the field; cannot save |
| 5 | Shorten and send a prompt, check Statistics | Prompts shortened rises by one |
| 6 | Open the window, then **Send original** | Statistics do not change |

### Checklist, Ollama engine

Set it up with [Ollama setup](ollama-setup.md) first.

| # | Do this | Expect |
|---|---|---|
| 1 | Settings → engine Ollama → **Test connection** | A success message |
| 2 | Optimize a long wordy prompt | Result shows the Ollama engine and a larger saving than rules alone |
| 3 | Quit Ollama and optimize again | Rule-based result plus a message that Ollama is not running |
| 4 | Set a model name you do not have | A "model not downloaded" message |
| 5 | Remove `OLLAMA_ORIGINS` and restart Ollama | An "access blocked" message |

## Sample prompts

A few starting points. Expand them past 100 tokens, or lower the minimum length in Settings.

- Filler: "Hi there! I hope you are doing well. I was wondering if you could please help me write a short summary of the following article. Thank you so much in advance!"
- Repetition: "Write a summary. Make sure the summary is short. Write a summary of the text below."
- Must be kept exactly: "Fix this function but do not rename any variable: `def add(a, b): return a + b`. See https://example.com/docs and keep the limit at 250 words."

## What is NOT tested

Being honest about gaps:

- **The live sites.** The adapters are tested against real ProseMirror and Quill editors in local fixture pages, not against chatgpt.com, claude.ai or gemini.google.com, which need a login. Selectors on the real sites are best guesses, and these sites change their pages without notice. Run the manual checklist on each live site before trusting a release.
- **A real model's quality.** Automated tests use a fake Ollama. How good or bad a given model's rewrites are can only be judged by trying it.
- **The "extension reloaded" toast** is covered by a unit test of its message text, not by an end-to-end test.
- **Token counts** are estimates, so no test can compare them with a real tokenizer.

## The extra end-to-end checks

During development, a larger set of browser checks was run from a scratch folder outside the repository. They loaded the real extension into Chrome, served ProseMirror and Quill pages under the three site host names, and drove the send gate, settings page and popup (about 120 checks in total). Those scripts are **not** part of this repository, so they cannot be rerun from here. Bringing them into `tests/` is a possible future task. See [Limitations](limitations.md).

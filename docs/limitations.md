# Limitations

What the extension cannot do, what has not been verified, and what could go wrong. Read this before relying on it.

## Not verified on the live sites

The adapters for ChatGPT, Claude and Gemini were tested against real ProseMirror and Quill editors in local test pages, **not** on chatgpt.com, claude.ai or gemini.google.com (those need a login). The selectors for the chat box and send button are best guesses.

**Effect:** on a live site, the window might not appear, the send button might not be recognised, or writing back might fail. If writing back fails, the extension reports it and copies the shorter text so you can paste it yourself. The Enter key is caught even if the send button is not.

**Why it can happen later too:** these sites change their pages without notice. See [Adding a site](adding-a-site.md) for how to update a selector.

## Savings

- **Rule-based savings are modest.** The engine only removes filler, polite wording, repeats and a fixed list of wordy phrases. A prompt that is already direct may save nothing. It cannot rephrase.
- **Token counts are estimates.** The extension does not use the real tokenizer of each model, so numbers can differ from what a chat site counts. Percentages are approximate. Statistics inherit this.
- **Saving tokens does not always mean better answers.** Removing context can change a reply, even when the checks pass. Read the shorter prompt before sending.

## The rule-based engine

- It works on English text. Other languages get little or no shortening.
- It can leave odd leftovers. For example, "Can you please read X?" keeps its question mark after the polite wrapper is removed.
- It does not understand meaning. It removes only what its lists recognise, and its checks look for missing code, links, numbers and restrictions, not for every possible change of meaning.

## The Ollama engine

- **Small models make mistakes.** The default `qwen2.5:3b` can garble long or messy prompts. The validator rejects many bad rewrites, and the rule-based result is used instead, but it cannot catch everything. A larger model such as `llama3.1:8b` helps.
- **The validator is heuristic.** It checks that code, links, numbers, names, acronyms and restrictions survive and that few new words appear. A rewrite can pass all of that and still shift the meaning slightly. The optional meaning check adds a second opinion from the same kind of model, which can also be wrong.
- **It can be slow.** From a few seconds to over a minute, depending on your computer, the model and the prompt length. The first request after idle time is slower because the model loads. Very long prompts may be cut by the model's own context limit.
- **Setup is manual.** Ollama must be installed, a model downloaded, and `OLLAMA_ORIGINS` set and applied by a full restart. See [Ollama setup](ollama-setup.md).
- **Local only, on purpose.** Only `127.0.0.1` and `localhost` are accepted. Ollama on another computer, or a cloud model, is not supported.

## Sites and browsers

- Only ChatGPT, Claude and Gemini are supported, in Chrome (and likely other Chromium browsers, untested). Firefox and Safari are not supported.
- Only the main message box is handled. Edit-message boxes, other inputs and mobile apps are not.
- If a site's editor refuses all three ways of writing text, the shorter prompt must be pasted manually.
- A page tab opened before you reload the extension keeps old scripts until you refresh it; the extension then shows "Refresh this page".

## Testing gaps

- The end-to-end browser checks used in development live outside this repository and cannot be rerun from it.
- The "Refresh this page" message after an extension reload is covered by a unit test of its wording, not an end-to-end test.
- See [Testing](testing.md) for the full list.

## Not yet done

- **Chrome Web Store release.** Publishing has not been prepared: a formal privacy policy page, store listing text and images, and a release checklist are still to do.
- **Real tokenizers** for exact counts.
- **More sites** beyond the three above.
- **Running the rule-based cleanup before the model**, which might reduce garbled output from small models. Not tried yet.

## Reporting problems

Please open an issue on the project's GitHub repository. Useful details: the site, the engine, whether the window appeared, any message shown, and (if you are comfortable sharing it) the prompt that went wrong. Do not paste anything private.

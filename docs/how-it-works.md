# How it works

This page follows one prompt from the moment you type it to the moment it is sent, in plain steps. For the parts and files behind each step, see [Architecture](architecture.md).

## 1. You type a prompt

The extension only runs on the supported sites: ChatGPT, Claude and Gemini. Each site has a small **adapter** that knows where the chat box and the send button are. You can switch any site off in Settings.

## 2. Two ways to start

| Way | What you do | What happens |
|---|---|---|
| **Send gate** (automatic) | Press Enter or click send on a long prompt | The send is held back and a window asks what to do |
| **⚡ Optimize button** (manual) | Click the floating button | The window opens for whatever is in the chat box, at any length |

The send gate only triggers when the prompt is at least the **minimum length** (default 100 tokens, changeable in Settings). Short prompts are never interrupted.

The floating **Optimize** button sits at the top right of the chat box:

![The Optimize button beside the chat box](images/manual-button.png)

When you press Enter on a long prompt, the send gate asks first:

![The "Shorten before sending?" window](images/send-gate.png)

## 3. The window

| Button | Result |
|---|---|
| **Optimize** | Shortens the prompt and shows the result |
| **Send original** | Sends your text exactly as you wrote it |
| **Edit** | Closes the window so you can keep typing |

After optimizing, the window shows:

- The original and shorter prompt, with removed words crossed out and added words highlighted.
- Token counts before and after, and the percentage saved.
- Which engine produced the result (Rule-based or Ollama).
- If the model was not used, a short plain-language reason.

You can then **send the shorter prompt**, insert it into the chat box, or copy it.

The result from the send gate, with removed words struck through in red and added words in green:

![Send gate result with differences](images/send-gate-result.png)

The window opened by the Optimize button shows the original and the shorter prompt side by side:

![Optimize window with token counts](images/optimize-window.png)

> These two screenshots were taken on a local test page that imitates the chat box, not on the real ChatGPT site. The extension's windows look the same on the real sites.

## 4. Shortening with rules (default)

The rule-based engine runs instantly and does not need anything installed. It works in these steps:

1. **Protect** things that must never change: code blocks, inline code, links, and text in quotes. They are swapped for placeholders and put back at the end.
2. **Remove filler**: greetings, "please", "I was wondering if", thank-you lines, and similar.
3. **Shorten wordy phrases**: for example, "in order to" becomes "to".
4. **Remove repeated sentences.**
5. **Verify.** The result must still contain every code block, link and number from the original, and must be shorter. If anything is missing, or it is not shorter, the original prompt is returned unchanged.

Rules can only remove what they recognize. A prompt that is already direct may come back with no savings, and the window says so.

## 5. Shortening with a local model (optional)

If you choose **Ollama** in Settings, the extension also asks a model running on your computer to rewrite the prompt. A rewrite can save more, but a small model can also make mistakes, so every rewrite is checked before use:

- It must be **shorter** than the original.
- It must keep every code block, link, number, file name, identifier and acronym.
- It must keep restrictions such as "not", "only", "except", "must" (different wording with the same meaning is accepted).
- It must not add many new words that were not in your prompt.

If a rewrite is rejected **only** because a restriction word such as "not" is missing, it is not thrown away completely: the window offers a **Review a shorter version** button, which shows it with a warning so you can decide. It is never used without your choice. See [Engines](engines.md).

If the first rewrite saves less than the target (20% by default), a second, stronger attempt is made. If you turn on the **meaning check**, the model is also asked whether the two versions mean the same thing.

Finally the router compares the model's rewrite with the rule-based result and **uses the shorter safe one**. If the model is offline, too slow, or rejected, you still get the rule-based result, with the reason shown. Prompts under about 25 tokens skip the model, since there is little to gain.

## 6. Sending

When you choose to send the shorter prompt, the extension writes it into the chat box, checks by reading it back that the text really arrived, and then clicks the site's own send button (or presses Enter if no button is found). Because the extension itself triggers this send, the gate lets it through instead of catching it again.

Writing into the chat box tries three methods in turn, since each site's editor behaves differently: simulated paste, then a text-insert command, then a direct change of the page text.

## 7. Statistics

The popup and Settings page show how many prompts were shortened and how many tokens were saved. A prompt is counted only when you actually use the shorter version (send it, insert it or copy it). Opening the window and then choosing **Send original** or **Edit** counts as nothing.

## What it never does

- It never sends anything on its own without you choosing a button.
- It never sends your prompt anywhere except, in Ollama mode, to the model on your own computer.
- It never replaces your prompt with something that failed the checks above.
- If something unexpected breaks, the send goes through as normal.

## Token counts are estimates

The extension does not use each model's real tokenizer. It estimates tokens from the text, so numbers can differ a little from what the chat site counts. Savings percentages are therefore approximate.

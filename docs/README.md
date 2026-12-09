# Prompt Token Optimizer: documentation

Prompt Token Optimizer is a Chrome extension that shortens your prompts before you send them to ChatGPT, Claude or Gemini, keeping the meaning and using fewer tokens. It works offline with simple rules, or with a local Ollama model if you turn that on. Nothing leaves your computer.

For installation and a quick start, see the [project README](../README.md).

## What it looks like

![Shortened prompt with differences](images/send-gate-result.png)

More screenshots are in [How it works](how-it-works.md) and [Settings](settings.md).

## Pages

### Using it

| Page | Read it to |
|---|---|
| [How it works](how-it-works.md) | Follow one prompt from typing to sending, step by step |
| [Settings](settings.md) | Understand every option, its default and its limits |
| [Ollama setup](ollama-setup.md) | Install Ollama, allow the extension, fix a 403, troubleshoot |
| [Engines](engines.md) | Compare the rule-based and Ollama engines and see how results are checked |
| [Privacy](privacy.md) | See what is read, what is stored and what is sent where |
| [Limitations](limitations.md) | Know what it cannot do and what has not been verified |

### Working on it

| Page | Read it to |
|---|---|
| [Architecture](architecture.md) | See the parts, where each runs, and diagrams of the data flow |
| [Adding a site](adding-a-site.md) | Support another chat website with a small adapter |
| [Testing](testing.md) | Run the automated tests and the manual checklists |

## Where to start

- **New user:** [How it works](how-it-works.md), then [Settings](settings.md).
- **Want the local model:** [Ollama setup](ollama-setup.md).
- **Developer:** [Architecture](architecture.md), then [Testing](testing.md).
- **Worried about your data:** [Privacy](privacy.md).

## Key facts

| | |
|---|---|
| Browser | Chrome (Manifest V3) |
| Sites | ChatGPT, Claude, Gemini |
| Default engine | Rule-based, instant, offline |
| Optional engine | Local model through Ollama, local addresses only |
| Send gate | Asks before sending prompts of 100 tokens or more (changeable) |
| Stored data | Settings and four counters, on your computer only |
| Tests | `node --test` (75 passing at last run) |

## Conventions

- "Token" counts are estimates, not the exact numbers a chat site uses.
- Diagrams use Mermaid, which GitHub draws automatically.
- Commands are shown for PowerShell on Windows; the Ollama page also gives macOS and Linux versions.

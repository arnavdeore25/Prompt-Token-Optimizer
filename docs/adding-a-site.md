# Adding a site

Each supported chat website is described by a small **adapter**: a file of about 15 lines that says where the chat box and send button are. Everything else (the window, the send gate, writing text back, settings) is shared. This page shows how to add a new site.

Current adapters: `extension/sites/chatgpt.js`, `claude.js`, `gemini.js`. The framework is `extension/sites/base.js`.

## What an adapter looks like

This is the Claude adapter, in full:

```js
PTOSites.register({
  id: "claude",
  hosts: ["claude.ai"],
  composerSelectors: [
    'div.ProseMirror[contenteditable="true"]',
    '[data-testid="chat-input"]',
    'div[contenteditable="true"][role="textbox"]',
    'fieldset div[contenteditable="true"]',
  ],
  sendSelectors: [
    'button[aria-label*="Send" i]',
    'button[data-testid="send-button"]',
  ],
});
```

| Field | Meaning |
|---|---|
| `id` | Short unique name. Used for the per-site switch in Settings |
| `hosts` | Host names the adapter applies to. A host also matches its subdomains |
| `composerSelectors` | CSS selectors for the chat box, **best guess first**. The first one that finds a visible, editable element wins |
| `sendSelectors` | CSS selectors for the send button. Used to catch clicks and to click send after optimizing |

Two generic fallbacks (`[contenteditable="true"][role="textbox"]` and `textarea`) are always tried after your selectors.

### Optional overrides

If selectors are not enough, an adapter may define any of these functions, which replace the default behavior:

| Function | Use when |
|---|---|
| `findComposer()` | The chat box cannot be found with a CSS selector |
| `read(el)` | The editor's text needs special reading |
| `write(el, text)` | The editor needs a special way to set text |
| `findSendButton(composer)` | The send button depends on the composer, or has no stable selector |

Most sites need none of them.

## Steps

### 1. Find the selectors

1. Open the site and right-click the chat box → **Inspect**.
2. Look for something stable: an `id`, a `data-testid`, a `role`, or a distinctive class. Avoid long auto-generated class names, since they change.
3. Do the same for the send button. Prefer `aria-label` or `data-testid`.
4. Test in the DevTools console, for example:

   ```js
   document.querySelector('div[contenteditable="true"][role="textbox"]')
   ```

   It should return the chat box and nothing else. Put several selectors in the list, since sites change their pages.

If the chat box is a wrapper (for example `<rich-textarea>` on Gemini), a selector that matches the wrapper is fine: the framework looks inside it for the editable part.

### 2. Create the adapter file

Create `extension/sites/mysite.js`:

```js
PTOSites.register({
  id: "mysite",
  hosts: ["chat.mysite.com"],
  composerSelectors: ['div[contenteditable="true"][role="textbox"]'],
  sendSelectors: ['button[aria-label*="Send" i]'],
});
```

### 3. Register it in the manifest

In `extension/manifest.json`:

1. Add the address to the content script `matches`, for example `"https://chat.mysite.com/*"`.
2. Add `"sites/mysite.js"` to the content script `js` list **after** `"sites/base.js"` and **before** `"content.js"`.

### 4. Add the per-site switch

In `extension/settings.js`, add the site to the `SITES` list and to `DEFAULTS.sites`:

```js
{ id: "mysite", label: "My Site" },
// ...
sites: Object.freeze({ chatgpt: true, claude: true, gemini: true, mysite: true }),
```

The Settings page builds its site switches from `SITES`, so the new switch appears by itself.

### 5. Test it

1. Reload the extension at `chrome://extensions`, then reload the site's tab.
2. Type a prompt over the minimum length and press Enter. The window should appear.
3. Click **Optimize**, then **Send the shorter prompt**. Check that the text in the chat box was replaced and sent.
4. Try the ⚡ button too, and the **Edit** and **Send original** buttons.
5. Run the automated tests:

   ```powershell
   node --test
   ```

   `tests/adapters.browser.test.js` can be extended with a new case for your adapter.

## How the framework behaves on the page

- **Reading:** text fields use their value. Rich editors are read block by block, so paragraphs are one line each.
- **Writing:** three methods are tried in turn (simulated paste, text-insert command, direct rebuild of the paragraphs). After each, the editor is read back and compared. Only a verified match counts as success. If none work, the shorter text is copied for you to paste instead.
- **Catching sends:** the gate listens for Enter and for clicks on anything matching `sendSelectors`. If your send button selector is wrong, clicks will not be caught, but Enter will.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| ⚡ button never appears | Host not in `matches`, adapter file missing from the manifest `js` list, or the chat box selectors match nothing visible |
| Window appears on Enter but sending after optimizing does nothing | `sendSelectors` match nothing; the extension falls back to a synthetic Enter, which some sites ignore |
| Text is replaced but the site still sends the old text | The editor ignores all three write methods. Add a custom `write(el, text)` |
| Nothing happens on one site only | The site is switched off in Settings |

## Please note

Selectors are guesses based on how each site looked when written. Sites change their markup without warning, which is why each field takes a list. The current adapters were tested against real ProseMirror and Quill editors in a local test page, **not** against the live sites. See [Limitations](limitations.md).

PTOSites.register({
  id: "gemini",
  hosts: ["gemini.google.com"],
  composerSelectors: [
    "rich-textarea .ql-editor",
    'div.ql-editor[contenteditable="true"]',
    "rich-textarea",
    'div[contenteditable="true"][aria-label*="prompt" i]',
    'textarea[aria-label*="prompt" i]',
  ],
  sendSelectors: [
    'button[aria-label*="Send" i]',
    "button.send-button",
  ],
});

PTOSites.register({
  id: "chatgpt",
  hosts: ["chatgpt.com", "chat.openai.com"],
  composerSelectors: [
    "#prompt-textarea",
    'div.ProseMirror[contenteditable="true"]',
    'textarea[name="prompt-textarea"]',
    'textarea[placeholder*="Message" i]',
  ],
  sendSelectors: [
    'button[data-testid="send-button"]',
    'button[aria-label*="Send" i]',
  ],
});

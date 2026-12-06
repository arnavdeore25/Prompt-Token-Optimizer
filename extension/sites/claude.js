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

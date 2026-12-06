"use strict";

/*
 * Browser tests for the site adapters (extension/sites/*.js).
 * Runs the real adapter code inside headless Chrome against small fixture
 * pages. Skipped automatically when Chrome is not installed.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const CHROME = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => p && fs.existsSync(p));

const SITES = path.join(__dirname, "..", "extension", "sites");
const ADAPTER_SRC = ["base", "chatgpt", "claude", "gemini"]
  .map((n) => fs.readFileSync(path.join(SITES, n + ".js"), "utf8"))
  .join("\n;\n");

const PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let chrome;
let profile;

async function openPage(html) {
  const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id;
      pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });

  await send("Page.navigate", { url: "data:text/html;charset=utf-8," + encodeURIComponent(html) });
  await sleep(400);

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description || "evaluate failed");
    }
    return r.result.result.value;
  };
  await evaluate(ADAPTER_SRC + ";true");
  return { evaluate, close: () => ws.close() };
}

const opts = { skip: CHROME ? false : "Chrome not found (set CHROME_PATH)" };

test.before(async () => {
  if (!CHROME) return;
  profile = fs.mkdtempSync(path.join(os.tmpdir(), "pto-adapters-"));
  chrome = spawn(
    CHROME,
    ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"],
    { stdio: "ignore" }
  );
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    try {
      await fetch(`http://127.0.0.1:${PORT}/json/version`);
      return;
    } catch (_) {
      /* not up yet */
    }
  }
  throw new Error("Chrome did not start");
});

test.after(async () => {
  if (chrome) chrome.kill();
  await sleep(500);
  if (profile) {
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch (_) {
      /* ignore */
    }
  }
});

const STYLE = "<style>body{margin:20px}#box{width:500px;min-height:80px;border:1px solid #888}textarea{width:500px;height:80px}</style>";

// ------------------------------------------------------------------

test("host matching: exact, subdomain, and no look-alike domains", opts, async () => {
  const p = await openPage("<body></body>");
  const id = (h) => p.evaluate(`(PTOSites.forHost(${JSON.stringify(h)}) || {}).id || null`);
  assert.equal(await id("chatgpt.com"), "chatgpt");
  assert.equal(await id("chat.openai.com"), "chatgpt");
  assert.equal(await id("www.chatgpt.com"), "chatgpt");
  assert.equal(await id("claude.ai"), "claude");
  assert.equal(await id("gemini.google.com"), "gemini");
  assert.equal(await id("notchatgpt.com"), null);
  assert.equal(await id("chatgpt.com.evil.example"), null);
  assert.equal(await id("example.com"), null);
  p.close();
});

test("textarea: find, write, read back", opts, async () => {
  const p = await openPage(`${STYLE}<textarea id="t" placeholder="Message"></textarea>`);
  const out = JSON.parse(
    await p.evaluate(`(async()=>{
      const el = PTOSites.findComposer(PTOSites.forHost('chatgpt.com'));
      const r = await PTOSites.write(el, 'line one\\nline two');
      return JSON.stringify({tag: el.tagName, r, v: PTOSites.read(el)});
    })()`)
  );
  assert.equal(out.tag, "TEXTAREA");
  assert.equal(out.r.ok, true);
  assert.equal(out.v, "line one\nline two");
  p.close();
});

test("rich editor: read keeps single newlines and empty lines", opts, async () => {
  const p = await openPage(
    `${STYLE}<div id="prompt-textarea" contenteditable="true" class="ProseMirror" style="min-height:80px;width:500px">` +
      `<p>first</p><p><br class="ProseMirror-trailingBreak"></p><p>third<br>soft break</p></div>`
  );
  const text = await p.evaluate(
    `PTOSites.read(PTOSites.findComposer(PTOSites.forHost('chatgpt.com')))`
  );
  assert.equal(text, "first\n\nthird\nsoft break");
  p.close();
});

test("rich editor: write replaces text and reports success", opts, async () => {
  const p = await openPage(
    `${STYLE}<div id="prompt-textarea" contenteditable="true" class="ProseMirror" style="min-height:80px;width:500px"><p>old text</p></div>`
  );
  const out = JSON.parse(
    await p.evaluate(`(async()=>{
      const el = PTOSites.findComposer(PTOSites.forHost('chatgpt.com'));
      const r = await PTOSites.write(el, 'new one\\nnew two\\n\\nnew four');
      return JSON.stringify({r, v: PTOSites.read(el)});
    })()`)
  );
  assert.equal(out.r.ok, true);
  assert.equal(PTOSites_lines(out.v), "new one\nnew two\nnew four");
  assert.ok(!out.v.includes("old text"));
  p.close();
});

test("wrapper element resolves to the inner editable (Gemini style)", opts, async () => {
  const p = await openPage(
    `${STYLE}<rich-textarea style="display:block"><div class="ql-editor" contenteditable="true" style="min-height:80px;width:500px"><p><br></p></div></rich-textarea>`
  );
  const cls = await p.evaluate(
    `PTOSites.findComposer(PTOSites.forHost('gemini.google.com')).className`
  );
  assert.equal(cls, "ql-editor");
  p.close();
});

test("hidden fallback textarea is ignored in favour of the visible editor", opts, async () => {
  const p = await openPage(
    `${STYLE}<textarea name="prompt-textarea" style="display:none"></textarea>` +
      `<div id="prompt-textarea" contenteditable="true" style="min-height:80px;width:500px"><p>x</p></div>`
  );
  const tag = await p.evaluate(`PTOSites.findComposer(PTOSites.forHost('chatgpt.com')).tagName`);
  assert.equal(tag, "DIV");
  p.close();
});

test("write reports failure when the editor rejects changes", opts, async () => {
  // An editor that instantly undoes every change.
  const p = await openPage(
    `${STYLE}<div id="prompt-textarea" contenteditable="true" style="min-height:80px;width:500px"><p>locked</p></div>` +
      `<script>const e=document.getElementById('prompt-textarea');
        new MutationObserver(()=>{ if(e.textContent!=='locked'){ e.innerHTML='<p>locked</p>'; } })
          .observe(e,{childList:true,subtree:true,characterData:true});</script>`
  );
  const r = JSON.parse(
    await p.evaluate(`(async()=>{
      const el = PTOSites.findComposer(PTOSites.forHost('chatgpt.com'));
      return JSON.stringify(await PTOSites.write(el, 'something else entirely'));
    })()`)
  );
  assert.equal(r.ok, false);
  p.close();
});

test("no composer on the page returns null", opts, async () => {
  const p = await openPage("<body><p>nothing to type in</p></body>");
  const found = await p.evaluate(`PTOSites.findComposer(PTOSites.forHost('claude.ai')) === null`);
  assert.equal(found, true);
  p.close();
});

// Same normalisation the adapter uses, so assertions ignore blank-line differences.
function PTOSites_lines(s) {
  return String(s)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

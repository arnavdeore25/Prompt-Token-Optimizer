# Ollama setup

Ollama is optional. The default rule-based engine needs none of this. Follow this page only if you want the **Local model via Ollama** engine (see [Engines](engines.md)).

Ollama runs a language model on your own computer. The extension talks to it directly at `http://127.0.0.1:11434`. No account, no cloud, no extra server.

## 1. Install Ollama

Download it from <https://ollama.com/download> and install it. Check it works:

```powershell
ollama --version
```

## 2. Download a model

```powershell
ollama pull qwen2.5:3b
```

`qwen2.5:3b` is the default model, about 2 GB. For better results on long or messy prompts, you can use a bigger one (needs more memory and is slower):

```powershell
ollama pull llama3.1:8b
```

List what you have:

```powershell
ollama list
```

## 3. Allow the extension (important)

Ollama refuses requests from browser extensions unless you allow them. Without this, the extension shows **access blocked** (the server answers `403`).

Set the variable **`OLLAMA_ORIGINS`** to `chrome-extension://*`.

### Windows

1. Quit Ollama completely: right-click the Ollama icon in the system tray (bottom right, you may need to click the `^` arrow) and choose **Quit**.
2. Open PowerShell and run:

   ```powershell
   setx OLLAMA_ORIGINS "chrome-extension://*"
   ```

3. Close that PowerShell window, then start **Ollama** again from the Start menu.

`setx` only affects programs started afterwards. If Ollama was already running when you set it, the change is ignored until you quit and start it again. This is the most common reason for a lasting 403.

### macOS

```bash
launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"
```

Then quit and reopen the Ollama app.

### Linux (systemd)

```bash
sudo systemctl edit ollama
```

Add:

```
[Service]
Environment="OLLAMA_ORIGINS=chrome-extension://*"
```

Then:

```bash
sudo systemctl daemon-reload
sudo systemctl restart ollama
```

## 4. Check it works from the command line

This pretends to be a browser extension. On Windows use `curl.exe` (plain `curl` in PowerShell is a different command):

```powershell
curl.exe -i -H "Origin: chrome-extension://test" http://127.0.0.1:11434/api/tags
```

| You see | Meaning |
|---|---|
| `HTTP/1.1 200 OK` and a list of models | Ready |
| `HTTP/1.1 403 Forbidden` | `OLLAMA_ORIGINS` is not active. Repeat step 3, making sure Ollama was fully quit first |
| Connection refused / could not connect | Ollama is not running. Start it |

## 5. Turn it on in the extension

1. Open the extension's [Settings](settings.md).
2. Under **Engine**, choose **Local model via Ollama**.
3. Leave the address as `http://127.0.0.1:11434` unless you changed Ollama's port.
4. Type or pick your model name.
5. Click **Test connection**. You should see a success message.
6. Click **Save**.

## Troubleshooting

| Message in the extension | Cause | Fix |
|---|---|---|
| Ollama is not running | Nothing answers at the address | Start Ollama; check the port in Settings |
| Access blocked / origin | `OLLAMA_ORIGINS` missing or not active | Step 3, then fully restart Ollama and re-run step 4 |
| Model not downloaded | Name in Settings is not installed | `ollama pull <name>`, or choose from `ollama list` |
| Timed out | Model too slow for your computer or the prompt is long | Use a smaller model, or close other heavy programs. The first request after a while is slower because the model is loading |
| Empty response | Model returned nothing | Try again or try another model |
| "Model rewrite was not used: …" | The rewrite failed a safety check | Not an error: the rule-based result was used. A larger model is rejected less often |

If the address field refuses your value, only `http://127.0.0.1` and `http://localhost` (with an optional port) are accepted. This is deliberate, so your prompts cannot be sent to another computer.

## Using a different port

If Ollama runs on another port (set with `OLLAMA_HOST`), put the same port in the extension's address, for example `http://127.0.0.1:11500`.

## Is my data safe?

The extension only contacts Ollama on your own machine. Prompts are not sent to the internet by this extension. See [Privacy](privacy.md).

# Keyfleet

Keyfleet is a local MCP server for macOS and Windows. Cursor and Codex can call it to run up to 20 sub-agents on **your** API tokens.

Save keys for FableAI, OpenAI, Anthropic, Gemini, OpenRouter, Groq, xAI, DeepSeek, Mistral, Together, Fireworks, Ollama, or any custom OpenAI-compatible, Anthropic, or Gemini endpoint. A FableAI key uses `https://api.fableaiapi.com/v1` and the default model `claude-sonnet-5-6`. Keyfleet tries those providers in the priority order you set and fails over to the next saved key when one is rejected or unavailable.

The parent chat in Cursor or Codex still uses that app's own model tokens for the conversation itself. To keep that spend small, the host is told to call `fleet_handoff` first. Keyfleet then plans the work, runs up to 20 agents on your keys, and returns a short brief. `fleet_run` and `fleet_fanout` are there when the split is already known.

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

The dashboard listens on [http://127.0.0.1:43147](http://127.0.0.1:43147). Add tokens there. They are stored in `~/.keyfleet/config.json` with owner-only permissions, and the dashboard only shows a masked hint afterward.

On Windows the same folder is `%USERPROFILE%\.keyfleet\config.json`.

CLI:

```bash
node bin/keyfleet.mjs status
node bin/keyfleet.mjs add --id fable --key YOUR_FABLE_TOKEN --model claude-sonnet-5-6
node bin/keyfleet.mjs add --id openrouter --key YOUR_TOKEN --model openai/gpt-4.1
node bin/keyfleet.mjs priority openrouter,anthropic,openai
node bin/keyfleet.mjs dashboard
```

Environment variables such as `FABLEAI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, and `GEMINI_API_KEY` also count when no key is saved for that provider.

## Connect Cursor

Add this to `.cursor/mcp.json`, using the absolute path of this repo:

```json
{
  "mcpServers": {
    "keyfleet": {
      "command": "node",
      "args": ["/absolute/path/to/keyfleet/bin/keyfleet.mjs", "mcp"],
      "env": {
        "KEYFLEET_WORKSPACE": "/absolute/path/to/the/project/agents/may/edit"
      }
    }
  }
}
```

The Connect tab in the dashboard fills in the paths for the machine that is running it.

## Connect Codex

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.keyfleet]
command = "node"
args = ["/absolute/path/to/keyfleet/bin/keyfleet.mjs", "mcp"]
tool_timeout_sec = 600
startup_timeout_sec = 20

[mcp_servers.keyfleet.env]
KEYFLEET_WORKSPACE = "/absolute/path/to/the/project/agents/may/edit"
```

Codex only forwards environment variables you name. Keys saved in the Keyfleet vault do not need to be listed there.

## Prefer these keys

Paste this into the project rules so the host delegates work to Keyfleet:

```text
You are the parent agent. Your own Cursor or Codex tokens are the scarce ones. Keyfleet bills the user's saved API keys, including FableAI and any other provider they added.
At the start of a task, call fleet_status. If a provider is ready, call fleet_handoff with the user's goal before you read the repo, search files, or write a long analysis yourself.
fleet_handoff plans the work, runs up to 20 agents on the user's keys, and returns a short brief. Reply from that brief. Do not repeat the investigation on your own tokens, and do not paste the brief back in full.
Use fleet_run or fleet_fanout only when you already know the exact split. Keep your own messages short.
Do the work yourself only when Keyfleet has no ready provider, the user asks you to act directly, or the brief says a step must happen in this chat.
Do not ask the user to paste API keys into chat. Point them at the local Keyfleet dashboard or the keyfleet CLI.
```

## What the sub-agents can do

Each agent can list, read, and search the workspace. File writes and shell commands are on by default and can be turned off in the dashboard. Paths cannot leave the workspace. Shell commands time out after 30 seconds.

## Tests

```bash
npm test
```

# Keyfleet

Keyfleet is a local MCP server for macOS and Windows. Cursor and Codex can call it to run up to 20 sub-agents on **your** API tokens.

Save keys for OpenAI, Anthropic, Gemini, OpenRouter, Groq, xAI, DeepSeek, Mistral, Together, Fireworks, Ollama, or any custom OpenAI-compatible, Anthropic, or Gemini endpoint. Keyfleet tries those providers in the priority order you set and fails over to the next saved key when one is rejected or unavailable.

The parent chat in Cursor or Codex still uses that app's own model tokens. Keyfleet takes the delegated work: `fleet_run` for one task, `fleet_fanout` for up to 20 independent tasks. Those agents bill the keys in your local vault.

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
node bin/keyfleet.mjs add --id openrouter --key YOUR_TOKEN --model openai/gpt-4.1
node bin/keyfleet.mjs priority openrouter,anthropic,openai
node bin/keyfleet.mjs dashboard
```

Environment variables such as `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, and `GEMINI_API_KEY` also count when no key is saved for that provider.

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
When Keyfleet is connected and fleet_status shows a ready provider, delegate model work to Keyfleet instead of doing that work on this chat's own tokens. Use fleet_run for one task and fleet_fanout for independent tasks, up to 20 at a time. Keyfleet bills the user's saved API keys in priority order and fails over to the next of those keys. Do not ask the user to paste API keys into chat; point them at the local Keyfleet dashboard or the keyfleet CLI.
```

## What the sub-agents can do

Each agent can list, read, and search the workspace. File writes and shell commands are on by default and can be turned off in the dashboard. Paths cannot leave the workspace. Shell commands time out after 30 seconds.

## Tests

```bash
npm test
```

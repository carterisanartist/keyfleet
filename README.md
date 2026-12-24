# CarterWare Keyfleet

CarterWare Keyfleet is a local MCP server for macOS and Windows. Codex and Cursor call it, and it dispatches up to 20 sub-agents on **your** API tokens.

Save keys for FableAI, OpenAI, Anthropic, Gemini, OpenRouter, Groq, xAI, DeepSeek, Mistral, Together, Fireworks, Ollama, or any custom OpenAI-compatible, Anthropic, or Gemini endpoint. Keys stack: the first ready provider is used first, and a rejected or empty key fails over to the next one.

## Install

You need Node.js 20 or newer and Git.

Mac or Linux:

```bash
git clone https://github.com/carterisanartist/keyfleet.git
cd keyfleet
sh install.sh
```

Windows:

```powershell
git clone https://github.com/carterisanartist/keyfleet.git
cd keyfleet
powershell -ExecutionPolicy Bypass -File install.ps1
```

The installer copies Keyfleet to `~/.carterware/keyfleet` (`%USERPROFILE%\.carterware\keyfleet` on Windows), connects it to Codex and Cursor, and opens the token dashboard at [http://127.0.0.1:43147](http://127.0.0.1:43147). Add tokens there. They stay in `~/.keyfleet/config.json`.

Install once on the computer. Cursor and Codex both use the same saved keys. Several projects can run at the same time: each Cursor or Codex chat works inside the folder it has open. Those chats share the keys, so they also share each provider's rate limit. Keyfleet does not switch folders by itself.

Then restart Codex, open the project folder, and say:

```text
code my game through Keyfleet
```

Codex is instructed to send as much of the job as possible through `fleet_handoff`. Keyfleet plans the work, dispatches the sub-agents on your saved keys, and Codex hands the next hard chunk back if more work remains.

## Setup prompt

If you want Codex to run the install itself, paste the prompt in [PROMPT.md](PROMPT.md).

## CLI

```bash
node bin/keyfleet.mjs status
node bin/keyfleet.mjs add --id fable --key YOUR_FABLE_TOKEN --model claude-sonnet-5-6
node bin/keyfleet.mjs priority fable,openrouter,anthropic
```

Environment variables such as `FABLEAI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, and `GEMINI_API_KEY` also count when no key is saved for that provider.

## What the sub-agents can do

Each agent can list, read, and search the open project folder. File writes and shell commands are on by default and can be turned off in the dashboard. Paths cannot leave that folder. Shell commands time out after 120 seconds, so a long OS or game build may still need the parent chat to finish the compile.

The parent chat still spends some of its own tokens on the conversation and the handoff. The planning, reading, and drafting bill your keys.

## Tests

```bash
npm test
```

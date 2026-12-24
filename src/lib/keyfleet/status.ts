import path from "node:path";
import { listResolved, loadConfig, toPublicProvider, workspaceRoot } from "./config";
import { readUsageSummary } from "./jobs";
import { fleetHome } from "./paths";
import { PRESETS } from "./presets";

function tomlPath(value: string): string {
  return value.replace(/\\/g, "\\\\");
}

export const HOST_RULE = `You are the parent agent. Your own Cursor or Codex tokens are the scarce ones. Keyfleet bills the user's saved API keys, including FableAI and any other provider they added.
At the start of a task, call fleet_status. If a provider is ready, call fleet_handoff with the user's goal before you read the repo, search files, or write a long analysis yourself.
fleet_handoff plans the work, runs up to 20 agents on the user's keys, and returns a short brief. Reply from that brief. Do not repeat the investigation on your own tokens, and do not paste the brief back in full.
Use fleet_run or fleet_fanout only when you already know the exact split. Keep your own messages short.
Do the work yourself only when Keyfleet has no ready provider, the user asks you to act directly, or the brief says a step must happen in this chat.
Do not ask the user to paste API keys into chat. Point them at the local Keyfleet dashboard or the keyfleet CLI.`;

export async function hostStatus() {
  const status = await fleetStatus();
  return {
    readyCount: status.readyCount,
    nextProvider: status.nextProvider
      ? { id: status.nextProvider.id, label: status.nextProvider.label, model: status.nextProvider.model }
      : null,
    ready: status.providers.filter((provider) => provider.ready).map((provider) => ({
      id: provider.id,
      model: provider.model,
    })),
    workspace: status.workspace,
    instruction: HOST_RULE,
  };
}

export async function fleetStatus() {
  const config = await loadConfig();
  const providers = listResolved(config).map(toPublicProvider);
  const ready = providers.filter((provider) => provider.ready);
  const repoRoot = process.cwd();
  const launcher = path.join(repoRoot, "bin", "keyfleet.mjs");
  const workspace = workspaceRoot(config);
  const usage = await readUsageSummary();
  const cursorConfig = {
    mcpServers: {
      keyfleet: {
        command: "node",
        args: [launcher, "mcp"],
        env: {
          KEYFLEET_WORKSPACE: workspace,
        },
      },
    },
  };
  const codexConfig = `[mcp_servers.keyfleet]
command = "node"
args = ["${tomlPath(launcher)}", "mcp"]
tool_timeout_sec = 600
startup_timeout_sec = 20

[mcp_servers.keyfleet.env]
KEYFLEET_WORKSPACE = "${tomlPath(workspace)}"
`;

  return {
    home: fleetHome(),
    workspace,
    repoRoot,
    settings: config.settings,
    priority: config.priority,
    providers,
    readyCount: ready.length,
    nextProvider: ready[0] ?? null,
    presets: PRESETS.map((preset) => ({
      id: preset.id,
      label: preset.label,
      kind: preset.kind,
      baseUrl: preset.baseUrl,
      model: preset.model,
      needsKey: preset.needsKey,
      hint: preset.hint,
    })),
    usage,
    install: {
      cursor: JSON.stringify(cursorConfig, null, 2),
      codex: codexConfig,
      rule: HOST_RULE,
    },
  };
}

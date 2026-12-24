import path from "node:path";
import { listResolved, loadConfig, toPublicProvider, workspaceRoot } from "./config";
import { readUsageSummary } from "./jobs";
import { fleetHome } from "./paths";
import { PRESETS } from "./presets";

function tomlPath(value: string): string {
  return value.replace(/\\/g, "\\\\");
}

export const HOST_RULE = `You are the parent agent for CarterWare Keyfleet. Your job is to coordinate. Keyfleet does the hard work on the user's saved API keys, including FableAI and any other provider they added.
Send as much of the job as possible through Keyfleet: planning, reading, searching, drafting, debugging, and implementation. Call fleet_status first. If a provider is ready, call fleet_handoff with the full request before you read the repo or write a long analysis yourself.
On every fleet_handoff, fleet_run, and fleet_fanout call, pass workspace as the absolute path of the folder Codex or Cursor has open. The same install works for a game, an OS, an app, a website, or any other project. Keyfleet stays inside that folder. It does not jump to another project by itself.
When the user says to code, build, or do the work through Keyfleet, CarterWare, or their own tokens, hand off the whole request. Keyfleet plans it and dispatches up to 20 sub-agents on the saved keys.
If the brief leaves more hard work, hand that next chunk back to fleet_handoff instead of doing it on your own tokens. Reply from the brief. Do not repeat the investigation, and do not paste the brief back in full.
Use fleet_run or fleet_fanout when you already know the split. Keep your own messages short.
Do the work yourself only when Keyfleet has no ready provider, the user asks you to act directly, or the brief says a step must happen in this chat.
Do not ask the user to paste API keys into chat. Point them at http://127.0.0.1:43147 or the keyfleet CLI.`;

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
      },
    },
  };
  const codexConfig = `[mcp_servers.keyfleet]
command = "node"
args = ["${tomlPath(launcher)}", "mcp"]
tool_timeout_sec = 600
startup_timeout_sec = 20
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

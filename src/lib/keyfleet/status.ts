import path from "node:path";
import { listResolved, loadConfig, toPublicProvider, workspaceRoot } from "./config";
import { readUsageSummary } from "./jobs";
import { fleetHome } from "./paths";
import { PRESETS } from "./presets";

function tomlPath(value: string): string {
  return value.replace(/\\/g, "\\\\");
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
      rule: `When Keyfleet is connected and fleet_status shows a ready provider, delegate model work to Keyfleet instead of doing that work on this chat's own tokens. Use fleet_run for one task and fleet_fanout for independent tasks, up to 20 at a time. Keyfleet bills the user's saved API keys in priority order and fails over to the next of those keys. Do not ask the user to paste API keys into chat; point them at the local Keyfleet dashboard or the keyfleet CLI.`,
    },
  };
}

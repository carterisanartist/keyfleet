import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { removeProvider, saveProvider, setPriority } from "./lib/keyfleet/config";
import { fleetStatus } from "./lib/keyfleet/status";
import { startKeyfleetMcp } from "./mcp/server";
import type { ProviderKind } from "./lib/keyfleet/types";

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}

function printHelp(): void {
  console.log(`Keyfleet — run Cursor and Codex sub-agents on your own API keys.

Usage:
  keyfleet mcp                         Start the MCP server on stdio
  keyfleet dashboard                   Open the local dashboard on port 43147
  keyfleet status                      Show ready providers and priority
  keyfleet add --id openrouter --key TOKEN [--model NAME] [--base-url URL] [--kind openai|anthropic|google]
  keyfleet remove --id openrouter
  keyfleet priority openrouter,anthropic,openai

Keys are stored in ~/.keyfleet/config.json with owner-only permissions.
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "help";

  if (command === "mcp") {
    startKeyfleetMcp();
    return;
  }

  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "status") {
    const status = await fleetStatus();
    console.log(JSON.stringify({
      readyCount: status.readyCount,
      nextProvider: status.nextProvider?.id ?? null,
      priority: status.priority,
      workspace: status.workspace,
      providers: status.providers.map((provider) => ({
        id: provider.id,
        ready: provider.ready,
        model: provider.model,
        keyHint: provider.keyHint,
        keySource: provider.keySource,
      })),
    }, null, 2));
    return;
  }

  if (command === "add") {
    const id = argValue(args, "--id");
    if (!id) throw new Error("Missing --id");
    const kind = argValue(args, "--kind") as ProviderKind | undefined;
    await saveProvider({
      id,
      apiKey: argValue(args, "--key"),
      model: argValue(args, "--model"),
      baseUrl: argValue(args, "--base-url"),
      label: argValue(args, "--label"),
      kind,
    });
    console.log(`Saved ${id}.`);
    return;
  }

  if (command === "remove") {
    const id = argValue(args, "--id");
    if (!id) throw new Error("Missing --id");
    await removeProvider(id);
    console.log(`Removed saved key for ${id}.`);
    return;
  }

  if (command === "priority") {
    const list = args[1];
    if (!list) throw new Error("Pass a comma-separated provider list.");
    await setPriority(list.split(",").map((item) => item.trim()).filter(Boolean));
    console.log("Priority updated.");
    return;
  }

  if (command === "dashboard") {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const child = spawn(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"), "dev", "-H", "127.0.0.1", "-p", "43147"], {
      cwd: root,
      stdio: "inherit",
    });
    child.on("exit", (code) => process.exit(code ?? 0));
    return;
  }

  printHelp();
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("installer connects Codex and Cursor and keeps existing instructions", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "carterware-home-"));
  const codex = path.join(home, ".codex");
  fs.mkdirSync(codex, { recursive: true });
  fs.writeFileSync(path.join(codex, "config.toml"), "[mcp_servers.other]\ncommand = \"echo\"\n");
  fs.writeFileSync(path.join(codex, "AGENTS.md"), "Keep my existing note.\n");

  const result = spawnSync(process.execPath, [path.join(repo, "scripts", "install.mjs"), "--no-start", "--source", repo], {
    cwd: repo,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      CODEX_HOME: codex,
      CARTERWARE_HOME: path.join(home, ".carterware", "keyfleet"),
    },
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const config = fs.readFileSync(path.join(codex, "config.toml"), "utf8");
  assert.match(config, /\[mcp_servers\.other\]/);
  assert.match(config, /\[mcp_servers\.keyfleet\]/);
  assert.match(config, /tool_timeout_sec = 600/);
  const agents = fs.readFileSync(path.join(codex, "AGENTS.md"), "utf8");
  assert.match(agents, /Keep my existing note/);
  assert.match(agents, /Send as much of the job as possible through Keyfleet/);
  assert.match(agents, /hand that next chunk back to fleet_handoff/);
  const cursor = JSON.parse(fs.readFileSync(path.join(home, ".cursor", "mcp.json"), "utf8"));
  assert.equal(cursor.mcpServers.keyfleet.command, "node");
  assert.equal(fs.existsSync(path.join(home, ".carterware", "keyfleet", "bin", "keyfleet.mjs")), true);
  fs.rmSync(home, { recursive: true, force: true });
});

#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BEGIN = "# BEGIN CARTERWARE KEYFLEET";
const END = "# END CARTERWARE KEYFLEET";
const SKIP = new Set([".git", ".next", "node_modules", "coverage"]);

const HOST_RULE = `You are the parent agent for CarterWare Keyfleet. Your job is to coordinate. Keyfleet does the hard work on the user's saved API keys, including FableAI and any other provider they added.
Send as much of the job as possible through Keyfleet: planning, reading, searching, drafting, debugging, and implementation. Call fleet_status first. If a provider is ready, call fleet_handoff with the full request before you read the repo or write a long analysis yourself.
On every fleet_handoff, fleet_run, and fleet_fanout call, pass workspace as the absolute path of the folder Codex or Cursor has open. The same install works for a game, an OS, an app, a website, or any other project. Keyfleet stays inside that folder. It does not jump to another project by itself.
When the user says to code, build, or do the work through Keyfleet, CarterWare, or their own tokens, hand off the whole request. Keyfleet plans it and dispatches up to 20 sub-agents on the saved keys.
If the brief leaves more hard work, hand that next chunk back to fleet_handoff instead of doing it on your own tokens. Reply from the brief. Do not repeat the investigation, and do not paste the brief back in full.
Use fleet_run or fleet_fanout when you already know the split. Keep your own messages short.
Do the work yourself only when Keyfleet has no ready provider, the user asks you to act directly, or the brief says a step must happen in this chat.
Do not ask the user to paste API keys into chat. Point them at http://127.0.0.1:43147 or the keyfleet CLI.`;

function argFlag(name) {
  return process.argv.includes(name);
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return "";
  return process.argv[index + 1] || "";
}

function homeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function codexHome() {
  return process.env.CODEX_HOME || path.join(homeDir(), ".codex");
}

function installRoot() {
  return process.env.CARTERWARE_HOME || path.join(homeDir(), ".carterware", "keyfleet");
}

function tomlPath(value) {
  return value.replace(/\\/g, "\\\\");
}

function replaceBlock(existing, block) {
  const wrapped = `${BEGIN}\n${block.trim()}\n${END}`;
  if (existing.includes(BEGIN) && existing.includes(END)) {
    return existing.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}`), wrapped);
  }
  const prefix = existing.trimEnd();
  return `${prefix ? `${prefix}\n\n` : ""}${wrapped}\n`;
}

function copyTree(source, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else fs.copyFileSync(from, to);
  }
}

function writeCodexConfig(launcher) {
  const dir = codexHome();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "config.toml");
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const block = `[mcp_servers.keyfleet]
command = "node"
args = ["${tomlPath(launcher)}", "mcp"]
tool_timeout_sec = 600
startup_timeout_sec = 20`;
  fs.writeFileSync(file, replaceBlock(existing, block));
}

function writeCodexInstructions() {
  const dir = codexHome();
  fs.mkdirSync(dir, { recursive: true });
  const override = path.join(dir, "AGENTS.override.md");
  const file = fs.existsSync(override) ? override : path.join(dir, "AGENTS.md");
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.writeFileSync(file, replaceBlock(existing, HOST_RULE));
  return file;
}

function writeCursorConfig(launcher) {
  const dir = path.join(homeDir(), ".cursor");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "mcp.json");
  let config = { mcpServers: {} };
  if (fs.existsSync(file)) {
    try {
      config = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw new Error(`Could not parse ${file}. Fix that file, then run the installer again.`);
    }
  }
  config.mcpServers = config.mcpServers && typeof config.mcpServers === "object" ? config.mcpServers : {};
  config.mcpServers.keyfleet = {
    command: "node",
    args: [launcher, "mcp"],
  };
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);

  const rules = path.join(dir, "rules");
  fs.mkdirSync(rules, { recursive: true });
  fs.writeFileSync(
    path.join(rules, "carterware-keyfleet.mdc"),
    `---\ndescription: Hand work to CarterWare Keyfleet so Cursor spends fewer of its own tokens\nalwaysApply: true\n---\n\n${HOST_RULE}\n`,
  );
}

function startDashboard(dest) {
  const nextBin = path.join(dest, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "dev", "-H", "127.0.0.1", "-p", "43147"], {
    cwd: dest,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
}

function main() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isFinite(major) || major < 20) {
    throw new Error("CarterWare Keyfleet needs Node.js 20 or newer.");
  }

  const source = path.resolve(argValue("--source") || path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const dest = path.resolve(installRoot());
  if (source !== dest) copyTree(source, dest);

  const install = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install"], {
    cwd: dest,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (install.status !== 0) throw new Error("npm install failed.");

  const launcher = path.join(dest, "bin", "keyfleet.mjs");
  writeCodexConfig(launcher);
  const instructions = writeCodexInstructions();
  writeCursorConfig(launcher);

  if (!argFlag("--no-start")) startDashboard(dest);

  console.log(`CarterWare Keyfleet is installed in ${dest}`);
  console.log(`Codex instructions: ${instructions}`);
  console.log("Add your API tokens at http://127.0.0.1:43147");
  console.log("Restart Codex, open the game folder, and say: code my game through Keyfleet");
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

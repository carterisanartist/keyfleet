#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
const cli = path.join(root, "src", "cli.ts");
const launchedFrom = process.cwd();

const child = spawn(process.execPath, [tsx, cli, ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    KEYFLEET_LAUNCH_CWD: process.env.KEYFLEET_LAUNCH_CWD || launchedFrom,
  },
  windowsHide: true,
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});

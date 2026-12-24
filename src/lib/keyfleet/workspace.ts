import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { FleetSettings } from "./types";
import type { ToolSpec } from "./providers";

const SKIP_DIRS = new Set([".git", "node_modules", ".next", "dist", "coverage"]);
const MAX_READ = 80_000;
const MAX_WRITE = 200_000;
const MAX_OUTPUT = 20_000;

export function agentTools(settings: FleetSettings): ToolSpec[] {
  const tools: ToolSpec[] = [
    {
      name: "list_dir",
      description: "List files and folders in a workspace directory.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Directory path relative to the workspace. Use . for the root." } },
        required: ["path"],
      },
    },
    {
      name: "read_file",
      description: "Read a UTF-8 text file from the workspace.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "File path relative to the workspace." } },
        required: ["path"],
      },
    },
    {
      name: "search_text",
      description: "Search workspace text files for a literal string.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Literal text to find." },
          path: { type: "string", description: "Optional directory to search, relative to the workspace." },
        },
        required: ["query"],
      },
    },
  ];
  if (settings.allowWrite) {
    tools.push({
      name: "write_file",
      description: "Create or overwrite a UTF-8 text file inside the workspace.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path relative to the workspace." },
          content: { type: "string", description: "Full file contents to write." },
        },
        required: ["path", "content"],
      },
    });
  }
  if (settings.allowShell) {
    tools.push({
      name: "run_command",
      description: "Run a shell command with the workspace as the working directory. Times out after 120 seconds.",
      parameters: {
        type: "object",
        properties: { command: { type: "string", description: "Shell command to run." } },
        required: ["command"],
      },
    });
  }
  return tools;
}

function sameOrInside(root: string, candidate: string): boolean {
  const normalize = (value: string) => (process.platform === "win32" ? value.toLowerCase() : value);
  const rootNorm = normalize(root);
  const candidateNorm = normalize(candidate);
  return candidateNorm === rootNorm || candidateNorm.startsWith(rootNorm.endsWith(path.sep) ? rootNorm : rootNorm + path.sep);
}

export function resolveWorkspacePath(root: string, relativePath: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, relativePath || ".");
  if (!sameOrInside(resolvedRoot, resolved)) {
    throw new Error("Path is outside the workspace.");
  }
  return resolved;
}

function clip(text: string, max = MAX_OUTPUT): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…truncated…`;
}

async function walkFiles(dir: string, root: string, found: string[], limit: number): Promise<void> {
  if (found.length >= limit) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (found.length >= limit) return;
    if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
    const full = path.join(dir, entry.name);
    if (!sameOrInside(root, full)) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walkFiles(full, root, found, limit);
    } else if (entry.isFile()) {
      found.push(full);
    }
  }
}

function runShell(command: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      env: process.env,
    });
    let output = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Command timed out after 120 seconds."));
    }, 120_000);
    const take = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT) output += chunk.toString("utf8");
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(clip(`exit ${code ?? "null"}\n${output}`));
    });
  });
}

export async function executeAgentTool(
  name: string,
  rawArgs: string,
  root: string,
  settings: FleetSettings,
): Promise<string> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    throw new Error("Tool arguments were not valid JSON.");
  }

  if (name === "list_dir") {
    const target = resolveWorkspacePath(root, String(args.path ?? "."));
    const entries = await fs.readdir(target, { withFileTypes: true });
    return entries
      .slice(0, 200)
      .map((entry) => `${entry.isDirectory() ? "dir " : "file"} ${entry.name}`)
      .join("\n") || "(empty)";
  }

  if (name === "read_file") {
    const target = resolveWorkspacePath(root, String(args.path ?? ""));
    const stat = await fs.stat(target);
    if (!stat.isFile()) throw new Error("Not a file.");
    if (stat.size > MAX_READ * 2) throw new Error("File is too large to read.");
    const text = await fs.readFile(target, "utf8");
    return clip(text, MAX_READ);
  }

  if (name === "search_text") {
    const query = String(args.query ?? "");
    if (!query) throw new Error("query is required.");
    const start = resolveWorkspacePath(root, String(args.path ?? "."));
    const files: string[] = [];
    const stat = await fs.stat(start);
    if (stat.isFile()) files.push(start);
    else await walkFiles(start, path.resolve(root), files, 400);
    const hits: string[] = [];
    for (const file of files) {
      if (hits.length >= 40) break;
      let text = "";
      try {
        const buffer = await fs.readFile(file);
        if (buffer.includes(0)) continue;
        text = buffer.toString("utf8");
      } catch {
        continue;
      }
      const lines = text.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        if (lines[index]?.includes(query)) {
          hits.push(`${path.relative(root, file)}:${index + 1}: ${lines[index].slice(0, 240)}`);
          if (hits.length >= 40) break;
        }
      }
    }
    return hits.join("\n") || "No matches.";
  }

  if (name === "write_file") {
    if (!settings.allowWrite) throw new Error("Writing files is turned off in Keyfleet settings.");
    const content = String(args.content ?? "");
    if (content.length > MAX_WRITE) throw new Error("File content is too large.");
    const target = resolveWorkspacePath(root, String(args.path ?? ""));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
    return `Wrote ${path.relative(root, target)} (${content.length} chars).`;
  }

  if (name === "run_command") {
    if (!settings.allowShell) throw new Error("Shell commands are turned off in Keyfleet settings.");
    const command = String(args.command ?? "").trim();
    if (!command) throw new Error("command is required.");
    return runShell(command, path.resolve(root));
  }

  throw new Error(`Unknown tool: ${name}`);
}

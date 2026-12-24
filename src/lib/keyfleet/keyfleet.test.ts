import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { loadConfig, saveProvider, saveSettings, setPriority, withCallWorkspace, workspaceRoot } from "./config";
import { fleetStatus } from "./status";
import { runFleet } from "./jobs";
import { parsePlan, runHandoff } from "./handoff";
import { PRESET_BY_ID } from "./presets";
import { resolveWorkspacePath } from "./workspace";

async function withHome(run: (home: string) => Promise<void>) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-"));
  const previous = process.env.KEYFLEET_HOME;
  process.env.KEYFLEET_HOME = home;
  try {
    await run(home);
  } finally {
    if (previous === undefined) delete process.env.KEYFLEET_HOME;
    else process.env.KEYFLEET_HOME = previous;
    await fs.rm(home, { recursive: true, force: true });
  }
}

function startMock(handler: (body: { model?: string; messages?: { role: string; content?: string }[] }) => unknown) {
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(chunk as Buffer));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
        model?: string;
        messages?: { role: string; content?: string }[];
      };
      const payload = handler(body);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    });
  });
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("mock failed to bind");
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done, fail) => server.close((error) => (error ? fail(error) : done()))),
      });
    });
  });
}

test("fable is a built-in OpenAI-compatible provider", () => {
  const fable = PRESET_BY_ID.get("fable");
  assert.equal(fable?.baseUrl, "https://api.fableaiapi.com/v1");
  assert.equal(fable?.model, "claude-sonnet-5-6");
});

test("older vaults put fable first when it was missing", async () => {
  await withHome(async (home) => {
    await fs.writeFile(path.join(home, "config.json"), JSON.stringify({ priority: ["openai", "anthropic"], providers: {}, settings: {} }));
    const status = await fleetStatus();
    assert.equal(status.priority[0], "fable");
  });
});

test("planner json becomes fleet tasks", () => {
  const tasks = parsePlan('{"tasks":[{"title":"One","prompt":"Read README"},{"title":"Two","prompt":"List routes"}]}', "fallback", 20);
  assert.equal(tasks.length, 2);
  assert.equal(tasks[1]?.prompt, "List routes");
  assert.equal(parsePlan("no json", "fallback goal", 20)[0]?.prompt, "fallback goal");
});

test("workspace follows the folder the host opened", async () => {
  await withHome(async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-project-"));
    const previousLaunch = process.env.KEYFLEET_LAUNCH_CWD;
    const previousWorkspace = process.env.KEYFLEET_WORKSPACE;
    delete process.env.KEYFLEET_WORKSPACE;
    process.env.KEYFLEET_LAUNCH_CWD = project;
    try {
      const config = await loadConfig();
      assert.equal(workspaceRoot(config), path.resolve(project));
      const other = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-other-"));
      const chosen = await withCallWorkspace(other, async () => workspaceRoot(await loadConfig()));
      assert.equal(chosen, path.resolve(other));
      await saveSettings({ workspace: other });
      assert.equal(workspaceRoot(await loadConfig()), path.resolve(other));
      await fs.rm(other, { recursive: true, force: true });
    } finally {
      if (previousLaunch === undefined) delete process.env.KEYFLEET_LAUNCH_CWD;
      else process.env.KEYFLEET_LAUNCH_CWD = previousLaunch;
      if (previousWorkspace === undefined) delete process.env.KEYFLEET_WORKSPACE;
      else process.env.KEYFLEET_WORKSPACE = previousWorkspace;
      await fs.rm(project, { recursive: true, force: true });
    }
  });
});

test("launcher keeps the folder Codex or Cursor started in", async () => {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-launch-"));
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-home-"));
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, [path.join(process.cwd(), "bin", "keyfleet.mjs"), "status"], {
    cwd: project,
    env: { ...process.env, KEYFLEET_HOME: home, KEYFLEET_WORKSPACE: "", KEYFLEET_LAUNCH_CWD: "" },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const status = JSON.parse(result.stdout) as { workspace: string };
  assert.equal(status.workspace, path.resolve(project));
  await fs.rm(project, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

test("two processes can save different keys without dropping either", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-lock-"));
  const { spawn } = await import("node:child_process");
  const script = `
    import { saveProvider } from ${JSON.stringify(path.join(process.cwd(), "src/lib/keyfleet/config.ts"))};
    const id = process.argv[1];
    await saveProvider({ id, apiKey: "sk-" + id + "-concurrent-key", model: "test-model", baseUrl: "https://example.com/v1", kind: "openai" });
  `;
  const run = (id: string) => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, id], {
      env: { ...process.env, KEYFLEET_HOME: home },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (chunk) => { err += chunk.toString(); });
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(err || `exit ${code}`)));
  });
  try {
    await Promise.all([run("alpha"), run("bravo")]);
    const previous = process.env.KEYFLEET_HOME;
    process.env.KEYFLEET_HOME = home;
    try {
      const config = await loadConfig();
      assert.equal(config.providers.alpha?.apiKey, "sk-alpha-concurrent-key");
      assert.equal(config.providers.bravo?.apiKey, "sk-bravo-concurrent-key");
    } finally {
      if (previous === undefined) delete process.env.KEYFLEET_HOME;
      else process.env.KEYFLEET_HOME = previous;
    }
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("workspace paths cannot escape the root", () => {
  const root = path.resolve("/tmp/keyfleet-root");
  assert.equal(resolveWorkspacePath(root, "src/app.ts"), path.join(root, "src/app.ts"));
  assert.throws(() => resolveWorkspacePath(root, "../secret.txt"), /outside the workspace/);
});

test("ollama stays unready until the user saves it", async () => {
  await withHome(async () => {
    const before = await fleetStatus();
    assert.equal(before.providers.find((provider) => provider.id === "ollama")?.ready, false);
    await saveProvider({ id: "ollama" });
    const after = await fleetStatus();
    assert.equal(after.providers.find((provider) => provider.id === "ollama")?.ready, true);
  });
});

test("status masks saved keys and keeps them out of the public payload", async () => {
  await withHome(async () => {
    await saveProvider({ id: "openai", apiKey: "sk-test-secret-key-123456", model: "gpt-4.1" });
    const status = await fleetStatus();
    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes("sk-test-secret-key-123456"), false);
    const openai = status.providers.find((provider) => provider.id === "openai");
    assert.equal(openai?.ready, true);
    assert.match(openai?.keyHint ?? "", /sk-/);
    const config = await loadConfig();
    assert.equal(config.providers.openai?.apiKey, "sk-test-secret-key-123456");
  });
});

test("priority chooses the first ready provider and fan-out runs 20 agents", async () => {
  await withHome(async (home) => {
    const seen: string[] = [];
    const mock = await startMock((body) => {
      const user = body.messages?.filter((message) => message.role === "user").at(-1)?.content ?? "";
      seen.push(body.model ?? "");
      return {
        choices: [{ message: { content: `handled:${user.split("Task:\n")[1] ?? user}` } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      };
    });
    try {
      await saveProvider({
        id: "second",
        label: "Second",
        kind: "openai",
        baseUrl: mock.url,
        model: "second-model",
        apiKey: "second-key",
      });
      await saveProvider({
        id: "first",
        label: "First",
        kind: "openai",
        baseUrl: mock.url,
        model: "first-model",
        apiKey: "first-key",
      });
      await setPriority(["first", "second"]);
      const tasks = Array.from({ length: 20 }, (_, index) => ({ prompt: `task ${index + 1}` }));
      const job = await runFleet(tasks, { concurrency: 20 });
      assert.equal(job.results.length, 20);
      assert.equal(job.results.every((result) => result.ok && result.providerId === "first"), true);
      assert.equal(job.results[0]?.text.includes("task 1"), true);
      assert.equal(seen.every((model) => model === "first-model"), true);
      const files = await fs.readdir(path.join(home, "jobs"));
      assert.equal(files.some((file) => file.endsWith(".json")), true);
    } finally {
      await mock.close();
    }
  });
});

test("failover uses the next saved key when the first provider rejects the call", async () => {
  await withHome(async () => {
    const bad = http.createServer((_request, response) => {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "bad key" }));
    });
    await new Promise<void>((resolve) => bad.listen(0, "127.0.0.1", () => resolve()));
    const badAddress = bad.address();
    if (!badAddress || typeof badAddress === "string") throw new Error("bad mock failed");
    const good = await startMock(() => ({
      choices: [{ message: { content: "recovered" } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }));
    try {
      await saveProvider({
        id: "broken",
        kind: "openai",
        baseUrl: `http://127.0.0.1:${badAddress.port}`,
        model: "broken-model",
        apiKey: "broken-key",
      });
      await saveProvider({
        id: "backup",
        kind: "openai",
        baseUrl: good.url,
        model: "backup-model",
        apiKey: "backup-key",
      });
      await setPriority(["broken", "backup"]);
      const job = await runFleet([{ prompt: "recover this" }]);
      assert.equal(job.results[0]?.ok, true);
      assert.equal(job.results[0]?.providerId, "backup");
      assert.equal(job.results[0]?.text, "recovered");
      assert.equal(job.results[0]?.attempts[0]?.providerId, "broken");
    } finally {
      await good.close();
      await new Promise<void>((resolve, reject) => bad.close((error) => (error ? reject(error) : resolve())));
    }
  });
});

test("handoff plans, runs workers, and returns a short brief", async () => {
  await withHome(async () => {
    const mock = await startMock((body) => {
      const system = body.messages?.find((message) => message.role === "system")?.content ?? "";
      const user = body.messages?.filter((message) => message.role === "user").at(-1)?.content ?? "";
      let content = "worker note";
      if (system.includes("Return JSON only")) {
        content = '{"tasks":[{"title":"Readme","prompt":"Summarize the readme"},{"title":"Routes","prompt":"List the routes"}]}';
      } else if (system.includes("short brief")) {
        content = "Brief: the workspace is Keyfleet and the routes are listed.";
      } else if (user.includes("Task:\n")) {
        content = `handled ${user.split("Task:\n")[1]}`;
      }
      return {
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 4, completion_tokens: 3 },
      };
    });
    try {
      await saveProvider({
        id: "fable",
        baseUrl: mock.url,
        model: "claude-sonnet-5-6",
        apiKey: "sk-ant-fai-test-key",
      });
      const result = await runHandoff("Explain this repo");
      assert.equal(result.taskCount, 2);
      assert.match(result.brief, /Brief:/);
      assert.equal(result.providerId, "fable");
      assert.equal(result.usage.inputTokens > 0, true);
    } finally {
      await mock.close();
    }
  });
});

test("MCP lists fleet tools over stdio", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "keyfleet-mcp-"));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"), path.join(process.cwd(), "src", "cli.ts"), "mcp"],
    env: { ...process.env, KEYFLEET_HOME: home },
    stderr: "pipe",
  });
  const client = new Client({ name: "keyfleet-test", version: "1.0.0" });
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name);
    for (const name of ["fleet_status", "fleet_handoff", "fleet_run", "fleet_fanout", "fleet_save_provider", "fleet_set_priority", "fleet_models"]) {
      assert.equal(names.includes(name), true);
    }
    const status = await client.callTool({ name: "fleet_status", arguments: {} });
    const text = status.content?.[0] && "text" in status.content[0] ? status.content[0].text : "";
    assert.match(text, /readyCount/);
    assert.match(text, /fleet_handoff/);
    assert.match(text, /absolute path of the folder/);
    assert.equal(text.includes("mcpServers"), false);
  } finally {
    await client.close();
    await fs.rm(home, { recursive: true, force: true });
  }
});

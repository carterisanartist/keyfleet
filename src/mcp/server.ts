import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { removeProvider, saveProvider, saveSettings, setPriority } from "../lib/keyfleet/config";
import { runFleet, readJob } from "../lib/keyfleet/jobs";
import { listResolved, loadConfig } from "../lib/keyfleet/config";
import { complete } from "../lib/keyfleet/providers";
import { runHandoff } from "../lib/keyfleet/handoff";
import { listModels } from "../lib/keyfleet/providers";
import { HOST_RULE, hostStatus } from "../lib/keyfleet/status";
import type { FanoutTask, ProviderKind } from "../lib/keyfleet/types";

function textResult(payload: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2) }],
    isError,
  };
}

function errorResult(error: unknown) {
  return textResult(error instanceof Error ? error.message : "Keyfleet failed", true);
}

const taskSchema = z.object({
  id: z.string().optional(),
  title: z.string().optional(),
  prompt: z.string().min(1),
  providerId: z.string().optional(),
  model: z.string().optional(),
});

export function createKeyfleetServer(): McpServer {
  const server = new McpServer(
    { name: "keyfleet", version: "1.0.0" },
    {
      instructions: HOST_RULE,
    },
  );

  server.registerTool(
    "fleet_status",
    {
      description:
        "Call this first. Returns which user providers are ready and the instruction to hand work to fleet_handoff so the parent chat spends fewer of its own tokens.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        return textResult(await hostStatus());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_save_provider",
    {
      description:
        "Save or update one of the user's providers. Prefer the local dashboard or CLI so the raw token is not stored in the chat transcript. Leave apiKey empty to keep the existing saved key.",
      inputSchema: z.object({
        id: z.string().describe("Provider id, such as openai, anthropic, openrouter, or a custom id."),
        label: z.string().optional(),
        kind: z.enum(["openai", "anthropic", "google"]).optional(),
        baseUrl: z.string().optional(),
        model: z.string().optional(),
        apiKey: z.string().optional().describe("Raw API token. Omit to keep the saved token."),
        enabled: z.boolean().optional(),
      }),
    },
    async (args) => {
      try {
        const fableKey = args.apiKey?.startsWith("sk-ant-fai-");
        await saveProvider({
          id: fableKey && args.id === "custom" ? "fable" : args.id,
          label: args.label,
          kind: args.kind as ProviderKind | undefined,
          baseUrl: args.baseUrl,
          model: args.model,
          apiKey: args.apiKey,
          enabled: args.enabled,
        });
        return textResult(await hostStatus());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_remove_provider",
    {
      description: "Remove a saved provider key from the local Keyfleet vault. Environment keys for that provider still apply until the user unsets them.",
      inputSchema: z.object({ id: z.string() }),
    },
    async ({ id }) => {
      try {
        await removeProvider(id);
        return textResult(await hostStatus());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_set_priority",
    {
      description: "Set the order Keyfleet tries the user's providers. The first ready provider is used before the rest.",
      inputSchema: z.object({
        priority: z.array(z.string()).min(1).describe("Provider ids, highest priority first."),
      }),
    },
    async ({ priority }) => {
      try {
        await setPriority(priority);
        return textResult(await hostStatus());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_test_provider",
    {
      description: "Send a tiny request with the user's key for one provider and report whether that key works.",
      inputSchema: z.object({
        id: z.string(),
        model: z.string().optional(),
      }),
    },
    async ({ id, model }) => {
      try {
        const config = await loadConfig();
        const provider = listResolved(config).find((item) => item.id === id);
        if (!provider) throw new Error(`Unknown provider: ${id}`);
        if (!provider.ready) throw new Error(`${provider.label} is not ready.`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45_000);
        try {
          const result = await complete(
            provider,
            model || provider.model,
            [{ role: "user", content: "Reply with the single word ready." }],
            [],
            controller.signal,
          );
          return textResult({
            ok: true,
            providerId: provider.id,
            model: model || provider.model,
            reply: result.text.trim(),
            usage: result.usage,
          });
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_handoff",
    {
      description:
        "Use this for as much of the job as possible. Give it the user's goal or the next hard chunk. Pass workspace as the absolute path of the folder Codex or Cursor has open. Keyfleet plans the work, runs up to 20 agents on the user's API keys, and returns a short brief. Call it again if more hard work remains.",
      inputSchema: z.object({
        goal: z.string().min(1).describe("The user's goal, in a short paragraph."),
        workspace: z.string().optional().describe("Absolute path of the open project folder. Use this for a game, OS, app, website, or any other project."),
        providerId: z.string().optional(),
        model: z.string().optional(),
      }),
    },
    async ({ goal, workspace, providerId, model }) => {
      try {
        return textResult(await runHandoff(goal, { providerId, model, workspace }));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_models",
    {
      description: "List model ids from one saved provider, including FableAI and custom gateways.",
      inputSchema: z.object({ id: z.string() }),
    },
    async ({ id }) => {
      try {
        const config = await loadConfig();
        const provider = listResolved(config).find((item) => item.id === id);
        if (!provider) throw new Error(`Unknown provider: ${id}`);
        if (!provider.ready) throw new Error(`${provider.label} is not ready.`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30_000);
        try {
          return textResult({ id, models: await listModels(provider, controller.signal) });
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_run",
    {
      description:
        "Run one sub-agent on the user's API keys. The agent can inspect the workspace and returns its result. Pass workspace as the open project folder. Use this for a single delegated task so the tokens come from the user's providers.",
      inputSchema: z.object({
        prompt: z.string().min(1),
        title: z.string().optional(),
        workspace: z.string().optional().describe("Absolute path of the open project folder."),
        providerId: z.string().optional(),
        model: z.string().optional(),
      }),
    },
    async (args) => {
      try {
        const job = await runFleet([
          { title: args.title, prompt: args.prompt, providerId: args.providerId, model: args.model },
        ], { workspace: args.workspace });
        const result = job.results[0];
        if (!result) return textResult(job);
        return textResult({
          ok: result.ok,
          providerId: result.providerId,
          model: result.model,
          text: result.text.slice(0, 4000),
          error: result.error,
          usage: result.usage,
          jobId: job.id,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_fanout",
    {
      description:
        "Run up to 20 sub-agents in parallel on the user's API keys. Each task is independent. Use this when work can be split, so those agents bill the user's providers instead of Cursor or Codex tokens.",
      inputSchema: z.object({
        tasks: z.array(z.union([z.string().min(1), taskSchema])).min(1).max(20),
        concurrency: z.number().int().min(1).max(20).optional(),
        workspace: z.string().optional().describe("Absolute path of the open project folder."),
      }),
    },
    async ({ tasks, concurrency, workspace }) => {
      try {
        const normalized: FanoutTask[] = tasks.map((task) => (typeof task === "string" ? { prompt: task } : task));
        const job = await runFleet(normalized, { concurrency, workspace });
        return textResult({
          jobId: job.id,
          status: job.status,
          results: job.results.map((result) => ({
            id: result.id,
            title: result.title,
            ok: result.ok,
            providerId: result.providerId,
            model: result.model,
            text: result.text.slice(0, 1500),
            error: result.error,
            usage: result.usage,
            durationMs: result.durationMs,
          })),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_job",
    {
      description: "Read a previous Keyfleet job by id, including partial results while a fan-out is still running.",
      inputSchema: z.object({ jobId: z.string() }),
    },
    async ({ jobId }) => {
      try {
        const job = await readJob(jobId);
        if (!job) throw new Error("Job not found.");
        return textResult(job);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "fleet_settings",
    {
      description: "Update Keyfleet limits: concurrency, tool rounds, workspace path, failover, file writes, and shell access.",
      inputSchema: z.object({
        concurrency: z.number().int().min(1).max(20).optional(),
        maxSteps: z.number().int().min(1).max(16).optional(),
        allowWrite: z.boolean().optional(),
        allowShell: z.boolean().optional(),
        failover: z.boolean().optional(),
        workspace: z.string().optional(),
      }),
    },
    async (args) => {
      try {
        await saveSettings(args);
        return textResult(await hostStatus());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

export function startKeyfleetMcp(): void {
  serveStdio(() => createKeyfleetServer());
  console.error("keyfleet MCP server running on stdio");
}

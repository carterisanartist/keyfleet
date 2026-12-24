import { loadConfig, workspaceRoot } from "./config";
import { routeCompletion } from "./router";
import { agentTools, executeAgentTool } from "./workspace";
import type { AgentResult, ChatMessage, FanoutTask, Usage } from "./types";

const SYSTEM = `You are a Keyfleet sub-agent. You run on the user's own API keys, not on Cursor or Codex account tokens.
Finish the assigned task. Use tools when the workspace can answer something you should not guess.
Stay inside the workspace. When the task is done, reply with the result only: what you found or changed, and any leftover risk.
Do not ask the user follow-up questions.`;

function addUsage(total: Usage, next: Usage): Usage {
  return {
    inputTokens: total.inputTokens + next.inputTokens,
    outputTokens: total.outputTokens + next.outputTokens,
  };
}

export async function runAgent(task: FanoutTask, index: number): Promise<AgentResult> {
  const started = Date.now();
  const config = await loadConfig();
  const root = workspaceRoot(config);
  const tools = agentTools(config.settings);
  const id = task.id?.trim() || `agent-${index + 1}`;
  const title = task.title?.trim() || task.prompt.trim().slice(0, 80) || id;
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `Workspace: ${root}\nTask:\n${task.prompt.trim()}`,
    },
  ];
  const steps: AgentResult["steps"] = [];
  let usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let providerId: string | undefined;
  let model: string | undefined;
  let attempts: AgentResult["attempts"] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4 * 60_000);

  try {
    if (!task.prompt.trim()) throw new Error("Task prompt is empty.");
    for (let step = 0; step < config.settings.maxSteps; step += 1) {
      const completion = await routeCompletion({
        messages,
        tools,
        providerId: task.providerId,
        model: task.model,
        signal: controller.signal,
      });
      providerId = completion.providerId;
      model = completion.model;
      attempts = completion.attempts;
      usage = addUsage(usage, completion.usage);

      if (completion.toolCalls.length === 0) {
        return {
          id,
          title,
          ok: true,
          text: completion.text.trim() || "(no text returned)",
          providerId,
          model,
          attempts,
          steps,
          usage,
          durationMs: Date.now() - started,
        };
      }

      messages.push({ role: "assistant", content: completion.text, toolCalls: completion.toolCalls });
      for (const call of completion.toolCalls) {
        let output: string;
        try {
          output = await executeAgentTool(call.name, call.arguments, root, config.settings);
        } catch (error) {
          output = `Tool error: ${error instanceof Error ? error.message : "failed"}`;
        }
        steps.push({ tool: call.name, detail: output.slice(0, 240) });
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: output });
      }
    }
    return {
      id,
      title,
      ok: false,
      text: "",
      error: `Stopped after ${config.settings.maxSteps} tool rounds.`,
      providerId,
      model,
      attempts,
      steps,
      usage,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    return {
      id,
      title,
      ok: false,
      text: "",
      error: error instanceof Error ? error.message : "Agent failed",
      providerId,
      model,
      attempts,
      steps,
      usage,
      durationMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function mapPool<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index] as T, index);
    }
  }
  const width = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: width }, () => run()));
  return results;
}

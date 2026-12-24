import { loadConfig, withCallWorkspace, workspaceRoot } from "./config";
import { runFleet } from "./jobs";
import { routeCompletion } from "./router";
import type { FanoutTask, Usage } from "./types";

const PLANNER = `You split work for a parent coding agent that wants to spend as few of its own tokens as possible.
Return JSON only, with this shape:
{"tasks":[{"title":"short title","prompt":"self-contained task"}]}
Use 1 task when the goal is small. Use more tasks, up to 20, when pieces can run independently.
Each prompt must say what to inspect or change and what to report back. Do not ask the parent agent to do the reading.`;

const SYNTH = `You write a short brief for a parent coding agent.
Use only the worker results. Include the answer, file paths, decisions, and leftover risks.
Stay under 350 words. Do not paste raw logs. The parent should be able to reply from this brief alone.`;

function addUsage(total: Usage, next: Usage): Usage {
  return {
    inputTokens: total.inputTokens + next.inputTokens,
    outputTokens: total.outputTokens + next.outputTokens,
  };
}

export function parsePlan(text: string, goal: string, limit: number): FanoutTask[] {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return [{ title: "Goal", prompt: goal }];
  try {
    const parsed = JSON.parse(match[0]) as { tasks?: { title?: string; prompt?: string }[] };
    const tasks = (parsed.tasks ?? [])
      .map((task) => ({
        title: task.title?.trim() || undefined,
        prompt: task.prompt?.trim() || "",
      }))
      .filter((task) => task.prompt)
      .slice(0, limit);
    return tasks.length ? tasks : [{ title: "Goal", prompt: goal }];
  } catch {
    return [{ title: "Goal", prompt: goal }];
  }
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…`;
}

export async function runHandoff(goal: string, options?: { providerId?: string; model?: string; workspace?: string }) {
  const trimmed = goal.trim();
  if (!trimmed) throw new Error("Handoff needs a goal.");
  return withCallWorkspace(options?.workspace, () => runHandoffInWorkspace(trimmed, options));
}

async function runHandoffInWorkspace(trimmed: string, options?: { providerId?: string; model?: string; workspace?: string }) {
  const config = await loadConfig();
  const workspace = workspaceRoot(config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8 * 60_000);
  let usage: Usage = { inputTokens: 0, outputTokens: 0 };
  try {
    const planned = await routeCompletion({
      messages: [
        { role: "system", content: PLANNER },
        { role: "user", content: `Workspace: ${workspace}\n\n${trimmed}` },
      ],
      tools: [],
      providerId: options?.providerId,
      model: options?.model,
      signal: controller.signal,
    });
    usage = addUsage(usage, planned.usage);
    const tasks = parsePlan(planned.text, trimmed, config.settings.maxAgents);
    const job = await runFleet(tasks, { concurrency: config.settings.concurrency, workspace });
    for (const result of job.results) usage = addUsage(usage, result.usage);

    const workerNotes = job.results.map((result) => ({
      title: result.title,
      ok: result.ok,
      providerId: result.providerId,
      text: clip(result.ok ? result.text : result.error || "failed", 1200),
    }));

    const brief = await routeCompletion({
      messages: [
        { role: "system", content: SYNTH },
        {
          role: "user",
          content: `Goal:\n${trimmed}\n\nWorker results:\n${JSON.stringify(workerNotes)}`,
        },
      ],
      tools: [],
      providerId: options?.providerId,
      model: options?.model,
      signal: controller.signal,
    });
    usage = addUsage(usage, brief.usage);

    return {
      brief: brief.text.trim() || "The fleet finished without a brief.",
      jobId: job.id,
      taskCount: tasks.length,
      providerId: brief.providerId,
      model: brief.model,
      usage,
      workers: job.results.map((result) => ({
        title: result.title,
        ok: result.ok,
        providerId: result.providerId,
      })),
    };
  } finally {
    clearTimeout(timer);
  }
}

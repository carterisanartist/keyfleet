import fs from "node:fs/promises";
import path from "node:path";
import { jobsDir, usagePath, fleetHome } from "./paths";
import type { AgentResult, FanoutTask, FleetJob } from "./types";
import { loadConfig, withCallWorkspace } from "./config";
import { mapPool, runAgent } from "./agent";

async function ensureJobs(): Promise<void> {
  await fs.mkdir(fleetHome(), { recursive: true, mode: 0o700 });
  await fs.mkdir(jobsDir(), { recursive: true, mode: 0o700 });
}

function jobPath(id: string): string {
  if (!/^[a-z0-9-]{6,80}$/.test(id)) throw new Error("Invalid job id.");
  return path.join(jobsDir(), `${id}.json`);
}

export async function readJob(id: string): Promise<FleetJob | null> {
  try {
    const text = await fs.readFile(jobPath(id), "utf8");
    return JSON.parse(text) as FleetJob;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

let jobWrite: Promise<unknown> = Promise.resolve();

async function writeJob(job: FleetJob): Promise<void> {
  const snapshot = JSON.stringify(job, null, 2);
  const run = jobWrite.then(async () => {
    await ensureJobs();
    const target = jobPath(job.id);
    const temp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temp, `${snapshot}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
  });
  jobWrite = run.catch(() => undefined);
  await run;
}

async function recordUsage(results: AgentResult[]): Promise<void> {
  await ensureJobs();
  const lines = results
    .filter((result) => result.providerId)
    .map((result) =>
      JSON.stringify({
        at: new Date().toISOString(),
        providerId: result.providerId,
        model: result.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        ok: result.ok,
      }),
    );
  if (lines.length) await fs.appendFile(usagePath(), `${lines.join("\n")}\n`, { mode: 0o600 });
}

export function newJobId(): string {
  return `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function runFleet(tasks: FanoutTask[], options?: { concurrency?: number; jobId?: string; workspace?: string }): Promise<FleetJob> {
  return withCallWorkspace(options?.workspace, () => runFleetInWorkspace(tasks, options));
}

async function runFleetInWorkspace(tasks: FanoutTask[], options?: { concurrency?: number; jobId?: string }): Promise<FleetJob> {
  const config = await loadConfig();
  if (tasks.length === 0) throw new Error("Add at least one task.");
  if (tasks.length > config.settings.maxAgents) {
    throw new Error(`Keyfleet runs at most ${config.settings.maxAgents} agents in one call.`);
  }
  const job: FleetJob = {
    id: options?.jobId || newJobId(),
    status: "running",
    createdAt: new Date().toISOString(),
    results: [],
  };
  await writeJob(job);
  const concurrency = Math.min(options?.concurrency ?? config.settings.concurrency, config.settings.maxAgents, tasks.length);
  try {
    const results = await mapPool(tasks, concurrency, async (task, index) => {
      const result = await runAgent(task, index);
      job.results[index] = result;
      await writeJob({ ...job, results: job.results.filter(Boolean) });
      return result;
    });
    job.results = results;
    job.status = "done";
    job.finishedAt = new Date().toISOString();
    await writeJob(job);
    await recordUsage(results);
    return job;
  } catch (error) {
    job.status = "error";
    job.error = error instanceof Error ? error.message : "Fleet failed";
    job.finishedAt = new Date().toISOString();
    await writeJob(job);
    throw error;
  }
}

export async function readUsageSummary(): Promise<{ calls: number; inputTokens: number; outputTokens: number; byProvider: Record<string, number> }> {
  try {
    const text = await fs.readFile(usagePath(), "utf8");
    const summary = { calls: 0, inputTokens: 0, outputTokens: 0, byProvider: {} as Record<string, number> };
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const row = JSON.parse(line) as { providerId?: string; inputTokens?: number; outputTokens?: number };
      summary.calls += 1;
      summary.inputTokens += row.inputTokens ?? 0;
      summary.outputTokens += row.outputTokens ?? 0;
      if (row.providerId) summary.byProvider[row.providerId] = (summary.byProvider[row.providerId] ?? 0) + 1;
    }
    return summary;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { calls: 0, inputTokens: 0, outputTokens: 0, byProvider: {} };
    }
    throw error;
  }
}

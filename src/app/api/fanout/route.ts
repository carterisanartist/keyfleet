import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { newJobId, readJob, runFleet } from "@/lib/keyfleet/jobs";
import type { FanoutTask } from "@/lib/keyfleet/types";

export async function POST(request: Request) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];
    const tasks: FanoutTask[] = rawTasks
      .map((task) => {
        if (typeof task === "string") return { prompt: task };
        if (task && typeof task === "object" && "prompt" in task && typeof task.prompt === "string") {
          return {
            prompt: task.prompt,
            title: "title" in task && typeof task.title === "string" ? task.title : undefined,
            providerId: "providerId" in task && typeof task.providerId === "string" ? task.providerId : undefined,
            model: "model" in task && typeof task.model === "string" ? task.model : undefined,
          };
        }
        return null;
      })
      .filter((task): task is FanoutTask => Boolean(task?.prompt.trim()));
    if (tasks.length === 0) return Response.json({ error: "Add at least one task." }, { status: 400 });
    const jobId = newJobId();
    const concurrency = typeof body.concurrency === "number" ? body.concurrency : undefined;
    void runFleet(tasks, { concurrency, jobId }).catch(() => undefined);
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (await readJob(jobId)) return Response.json({ jobId, status: "running" });
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return Response.json({ error: "The fleet did not start." }, { status: 500 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not start the fleet." }, { status: 400 });
  }
}

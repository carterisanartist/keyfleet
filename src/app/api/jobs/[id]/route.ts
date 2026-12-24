import { readJob } from "@/lib/keyfleet/jobs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const job = await readJob(id);
    if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
    return Response.json(job);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not read job." }, { status: 400 });
  }
}

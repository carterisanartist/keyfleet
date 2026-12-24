import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { runHandoff } from "@/lib/keyfleet/handoff";

export async function POST(request: Request) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    const goal = typeof body.goal === "string" ? body.goal : "";
    const providerId = typeof body.providerId === "string" ? body.providerId : undefined;
    const model = typeof body.model === "string" ? body.model : undefined;
    return Response.json(await runHandoff(goal, { providerId, model }));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Handoff failed." }, { status: 400 });
  }
}

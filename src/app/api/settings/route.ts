import { saveSettings } from "@/lib/keyfleet/config";
import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { fleetStatus } from "@/lib/keyfleet/status";
import type { FleetSettings } from "@/lib/keyfleet/types";

export async function POST(request: Request) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    const patch: Partial<FleetSettings> = {};
    if (typeof body.concurrency === "number") patch.concurrency = body.concurrency;
    if (typeof body.maxSteps === "number") patch.maxSteps = body.maxSteps;
    if (typeof body.allowWrite === "boolean") patch.allowWrite = body.allowWrite;
    if (typeof body.allowShell === "boolean") patch.allowShell = body.allowShell;
    if (typeof body.failover === "boolean") patch.failover = body.failover;
    if (typeof body.workspace === "string") patch.workspace = body.workspace;
    await saveSettings(patch);
    return Response.json(await fleetStatus());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save settings." }, { status: 400 });
  }
}

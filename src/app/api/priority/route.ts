import { setPriority } from "@/lib/keyfleet/config";
import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { fleetStatus } from "@/lib/keyfleet/status";

export async function POST(request: Request) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    if (!Array.isArray(body.priority) || body.priority.some((item) => typeof item !== "string")) {
      return Response.json({ error: "priority must be a list of provider ids." }, { status: 400 });
    }
    await setPriority(body.priority as string[]);
    return Response.json(await fleetStatus());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save priority." }, { status: 400 });
  }
}

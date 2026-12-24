import { removeProvider } from "@/lib/keyfleet/config";
import { crossSiteBlock } from "@/lib/keyfleet/guard";
import { fleetStatus } from "@/lib/keyfleet/status";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const { id } = await context.params;
    await removeProvider(id);
    return Response.json(await fleetStatus());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not remove provider." }, { status: 400 });
  }
}

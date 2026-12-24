import { saveProvider } from "@/lib/keyfleet/config";
import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { fleetStatus } from "@/lib/keyfleet/status";
import type { ProviderKind } from "@/lib/keyfleet/types";

export async function POST(request: Request) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return Response.json({ error: "Provider id is required." }, { status: 400 });
    const kind = body.kind === "openai" || body.kind === "anthropic" || body.kind === "google" ? (body.kind as ProviderKind) : undefined;
    await saveProvider({
      id,
      label: typeof body.label === "string" ? body.label : undefined,
      kind,
      baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
      model: typeof body.model === "string" ? body.model : undefined,
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    });
    return Response.json(await fleetStatus());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save provider." }, { status: 400 });
  }
}

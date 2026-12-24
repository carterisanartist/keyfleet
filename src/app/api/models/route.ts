import { listResolved, loadConfig } from "@/lib/keyfleet/config";
import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { listModels } from "@/lib/keyfleet/providers";

export async function POST(request: Request) {
  const blocked = crossSiteBlock(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    const id = typeof body.id === "string" ? body.id : "";
    const config = await loadConfig();
    const provider = listResolved(config).find((item) => item.id === id);
    if (!provider) return Response.json({ error: "Unknown provider." }, { status: 404 });
    if (!provider.ready) return Response.json({ error: `${provider.label} is not ready.` }, { status: 400 });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      return Response.json({ id, models: await listModels(provider, controller.signal) });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not list models." }, { status: 400 });
  }
}

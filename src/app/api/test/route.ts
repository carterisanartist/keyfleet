import { listResolved, loadConfig } from "@/lib/keyfleet/config";
import { crossSiteBlock, readJson } from "@/lib/keyfleet/guard";
import { complete } from "@/lib/keyfleet/providers";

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
    const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : provider.model;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const result = await complete(
        provider,
        model,
        [{ role: "user", content: "Reply with the single word ready." }],
        [],
        controller.signal,
      );
      return Response.json({ ok: true, providerId: provider.id, model, reply: result.text.trim(), usage: result.usage });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Provider test failed." }, { status: 400 });
  }
}

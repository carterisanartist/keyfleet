export function crossSiteBlock(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return Response.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  return null;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await request.json()) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Expected a JSON object.");
    return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Error && error.message === "Expected a JSON object.") throw error;
    throw new Error("Request body must be JSON.");
  }
}

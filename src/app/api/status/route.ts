import { fleetStatus } from "@/lib/keyfleet/status";

export async function GET() {
  try {
    return Response.json(await fleetStatus());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not read status." }, { status: 500 });
  }
}

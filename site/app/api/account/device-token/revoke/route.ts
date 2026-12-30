import { headers } from "next/headers";
import { revokeCurrentSession } from "@/lib/account/session";
import { bearer } from "@/lib/shares";

/** Called by the Nootle app when it signs out, so its device token stops working on nootle.ai too. */
export async function POST() {
  if (!bearer(await headers())) return Response.json({ error: "Missing device token" }, { status: 401 });
  await revokeCurrentSession({ device: true });
  return new Response(null, { status: 204 });
}

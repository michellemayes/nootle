import { clearSessionCookie, revokeCurrentSession } from "@/lib/account/session";

/** Signs this browser out, and revokes its session so a copied cookie stops working too. */
export async function POST() {
  await revokeCurrentSession({ device: false });
  await clearSessionCookie();
  return new Response(null, { status: 204 });
}

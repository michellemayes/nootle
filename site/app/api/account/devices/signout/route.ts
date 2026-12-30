import { getCurrentAccount, setSessionCookie } from "@/lib/account/session";
import { updateAccount } from "@/lib/account/store";

/** Signs every connected Mac out by revoking their device tokens. This browser stays signed in. */
export async function POST() {
  const current = await getCurrentAccount({ device: false });
  if (!current) return Response.json({ error: "Sign in first" }, { status: 401 });
  const account = await updateAccount(current.id, (a) => {
    a.deviceVersion += 1;
    a.revokedSessions = [];
  });
  if (!account) return Response.json({ error: "Sign in first" }, { status: 401 });
  await setSessionCookie(account);
  return new Response(null, { status: 204 });
}

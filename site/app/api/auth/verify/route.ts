import { openMagicLink } from "@/lib/account/magic";
import { setSessionCookie } from "@/lib/account/session";
import { createAccount, defaultStore } from "@/lib/account/store";
import { referralFromCookie } from "@/lib/referral-offer";

const expired = (url: URL) => Response.redirect(new URL("/signin?error=expired", url), 303);

/** Links from emails sent before the confirm page: they open it, and sign nothing in. */
export function GET(request: Request) {
  const url = new URL(request.url);
  const confirm = new URL("/signin/confirm", url);
  const token = url.searchParams.get("token");
  if (token) confirm.searchParams.set("token", token);
  return Response.redirect(confirm, 303);
}

/**
 * The confirm page's button: signs this browser in, creating the account the
 * first time, then sends it on. Only a same-site form can post here, and each
 * link works once, so neither an email scanner's prefetch nor another site
 * can sign a browser in.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get("sec-fetch-site") !== "same-origin" && request.headers.get("origin") !== url.origin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const magic = openMagicLink(form?.get("token"));
  if (!magic || !(await defaultStore().useMagicLink(magic.nonce))) return expired(url);

  const account = await createAccount({ email: magic.email, referredBy: (await referralFromCookie()) ?? undefined });
  await setSessionCookie(account);

  const target = magic.appState
    ? `/signin/app?state=${encodeURIComponent(magic.appState)}`
    : (magic.next ?? "/account");
  return Response.redirect(new URL(target, url), 303);
}

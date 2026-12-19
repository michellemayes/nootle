import { isKnownRedirect, openAuthorizeRequest } from "@/lib/oauth";

/** Who a sealed sign-in request is for, so the Nootle app can ask before it hands over the key. */
export function GET(request: Request) {
  const authorize = openAuthorizeRequest(new URL(request.url).searchParams.get("request"));
  if (!authorize) return Response.json({ error: "expired" }, { status: 404 });
  return Response.json({
    client_name: authorize.client_name || "An AI app",
    redirect_host: new URL(authorize.redirect_uri).host,
    known: isKnownRedirect(authorize.redirect_uri),
  });
}

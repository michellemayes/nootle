import { NextResponse, type NextRequest } from "next/server";
import { serialize } from "flags/next";
import { REFERRAL_COOKIE, normalizeReferralCode } from "@/lib/account/types";
import { homeFlags, homeLayout } from "@/flags";
import { LAYOUT_COOKIE, VISITOR_COOKIE, VISITOR_HEADER, isHomeLayout } from "@/lib/home-experiment";

const SIXTY_DAYS = 60 * 24 * 60 * 60;
const ONE_YEAR = 365 * 24 * 60 * 60;

const cookieOptions = (maxAge: number) => ({
  maxAge,
  path: "/",
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
});

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname !== "/") return referral(request);
  // If the flag can't be served, app/page.tsx renders the current page.
  return home(request).catch((error) => {
    console.error("home-layout flag failed", error);
    return NextResponse.next();
  });
}

/** `/` serves one of two precomputed home pages. `?home=calm` or `?home=current` previews one without joining the test. */
async function home(request: NextRequest) {
  const preview = request.nextUrl.searchParams.get("home");
  const known = request.cookies.get(VISITOR_COOKIE)?.value;
  const visitor = known ?? crypto.randomUUID();

  const headers = new Headers(request.headers);
  headers.set(VISITOR_HEADER, visitor);
  const layout = isHomeLayout(preview) ? preview : await homeLayout(new Request(request.url, { headers }));
  const code = await serialize(homeFlags, [layout]);

  const response = NextResponse.rewrite(new URL(`/home/${code}`, request.url), { request: { headers } });
  if (isHomeLayout(preview)) return response;
  if (!known) response.cookies.set(VISITOR_COOKIE, visitor, cookieOptions(ONE_YEAR));
  // Readable by the analytics script, which tags conversion events with it.
  response.cookies.set(LAYOUT_COOKIE, layout, cookieOptions(ONE_YEAR));
  return response;
}

/** /r/<code> remembers the friend's code for sign-up and checkout. */
function referral(request: NextRequest) {
  const response = NextResponse.next();
  const code = normalizeReferralCode(request.nextUrl.pathname.split("/")[2]);
  if (code) {
    // Readable by /pricing's script, which shows the discount; it's not a secret.
    response.cookies.set(REFERRAL_COOKIE, code, cookieOptions(SIXTY_DAYS));
  }
  return response;
}

export const config = {
  matcher: ["/", "/r/:code"],
};

import { NextResponse, type NextRequest } from "next/server";
import { homeLanding } from "@/flags";
import { REFERRAL_COOKIE, normalizeReferralCode } from "@/lib/account/types";
import { LANDING_COOKIE, VISITOR_COOKIE, isHomeVariant, type HomeVariant } from "@/lib/landing";

const SIXTY_DAYS = 60 * 24 * 60 * 60;
const cookieDefaults = {
  maxAge: SIXTY_DAYS,
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
} as const;

export async function proxy(request: NextRequest) {
  return request.nextUrl.pathname === "/" ? home(request) : referral(request);
}

/** `/` serves one of the home page variants from the `home-landing` flag; the URL stays `/`. */
async function home(request: NextRequest) {
  const visitorId = request.cookies.get(VISITOR_COOKIE)?.value ?? crypto.randomUUID();
  const variant = await pickVariant(visitorId);

  const url = request.nextUrl.clone();
  url.pathname = `/landing/${variant}`;
  const response = NextResponse.rewrite(url);
  response.cookies.set(VISITOR_COOKIE, visitorId, { ...cookieDefaults, httpOnly: true });
  // Readable by trackConversion, so downloads and sign-ups on any page carry the variant.
  response.cookies.set(LANDING_COOKIE, variant, cookieDefaults);
  return response;
}

async function pickVariant(visitorId: string): Promise<HomeVariant> {
  try {
    const value = await homeLanding.run({ identify: { visitor: { id: visitorId } } });
    return isHomeVariant(value) ? value : "classic";
  } catch {
    return "classic";
  }
}

/** /r/<code> remembers the friend's code for sign-up and checkout. */
function referral(request: NextRequest) {
  const response = NextResponse.next();
  const code = normalizeReferralCode(request.nextUrl.pathname.split("/")[2]);
  if (code) {
    // Readable by /pricing's script, which shows the discount; it's not a secret.
    response.cookies.set(REFERRAL_COOKIE, code, cookieDefaults);
  }
  return response;
}

export const config = {
  matcher: ["/", "/r/:code"],
};

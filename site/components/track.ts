import { track } from "@vercel/analytics";
import { HOME_FLAG, LANDING_COOKIE } from "@/lib/landing";

export type Conversion = "Download" | "Sign up";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export function landingVariant() {
  return document.cookie.match(new RegExp(`(?:^|; )${LANDING_COOKIE}=([^;]*)`))?.[1];
}

/** Records a conversion in Vercel Web Analytics and GA4, tagged with the home page variant the visitor saw. */
export function trackConversion(name: Conversion, props: Record<string, string> = {}) {
  const landing = landingVariant();
  const data = landing ? { ...props, landing } : props;
  track(name, data, landing ? { flags: [HOME_FLAG] } : undefined);
  window.gtag?.("event", name.toLowerCase().replace(" ", "_"), data);
}

export const HOME_LAYOUTS = ["current", "calm"] as const;
export type HomeLayout = (typeof HOME_LAYOUTS)[number];

export const HOME_FLAG = "home-layout";

/** Stable per-browser id that Vercel Flags buckets on. */
export const VISITOR_COOKIE = "nootle-visitor";
/** Carries a newly minted visitor id to the flag on the request that sets the cookie. */
export const VISITOR_HEADER = "x-nootle-visitor";
/** The layout this browser last saw on the home page, so later conversions can be attributed to it. */
export const LAYOUT_COOKIE = "nootle-home";

export const isHomeLayout = (value: unknown): value is HomeLayout =>
  typeof value === "string" && (HOME_LAYOUTS as readonly string[]).includes(value);

export const HOME_VARIANTS = ["classic", "focus"] as const;
export type HomeVariant = (typeof HOME_VARIANTS)[number];

export const HOME_FLAG = "home-landing";
/** Random id the home page split buckets on, so a visitor keeps their variant. */
export const VISITOR_COOKIE = "nootle-vid";
/** The variant this visitor saw, read by trackConversion on every page. */
export const LANDING_COOKIE = "nootle-landing";

export function isHomeVariant(value: unknown): value is HomeVariant {
  return HOME_VARIANTS.includes(value as HomeVariant);
}

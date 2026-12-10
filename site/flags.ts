import { flag } from "flags/next";
import { vercelAdapter } from "@flags-sdk/vercel";
import { HOME_FLAG, HOME_VARIANTS, type HomeVariant } from "@/lib/landing";

export type Entities = { visitor?: { id: string } };

/** The home page A/B test. Split and kill switch live in Vercel → nootle → Flags. */
export const homeLanding = flag<HomeVariant, Entities>({
  key: HOME_FLAG,
  description: "Home page A/B test: the current page against the focused, download-first page.",
  adapter: vercelAdapter(),
  defaultValue: "classic",
  options: HOME_VARIANTS.map((value) => ({ value, label: value })),
});

import { dedupe, flag } from "flags/next";
import { vercelAdapter } from "@flags-sdk/vercel";
import { VISITOR_COOKIE, VISITOR_HEADER } from "@/lib/home-experiment";

type Entities = { visitor?: { id: string } };

const identify = dedupe(({ cookies, headers }): Entities => {
  const id = cookies.get(VISITOR_COOKIE)?.value ?? headers.get(VISITOR_HEADER);
  return id ? { visitor: { id } } : {};
});

/** Splits home page visitors between the original page and the calm one. Weights live in Vercel Flags. */
export const homeLayout = flag<"current" | "calm", Entities>({
  key: "home-layout",
  description: "Home page A/B test: current page vs the calm, download-focused page",
  defaultValue: "current",
  options: [
    { value: "current", label: "Current page" },
    { value: "calm", label: "Calm page" },
  ],
  identify,
  adapter: vercelAdapter(),
});

export const homeFlags = [homeLayout] as const;

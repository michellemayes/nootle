import {
  CalendarClock,
  Gauge,
  Handshake,
  Languages,
  MessageSquareText,
  Newspaper,
  Plug,
  Radio,
  Stamp,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";

// Mirrors site/lib/account/plans.ts, the source of truth on nootle.ai.

export type PlanInterval = "monthly" | "yearly" | "lifetime";

export interface PriceOption {
  interval: PlanInterval;
  label: string;
  price: number;
  cadence: string;
}

export const PRICES: PriceOption[] = [
  { interval: "monthly", label: "Monthly", price: 2.99, cadence: "/month" },
  { interval: "yearly", label: "Yearly", price: 29.99, cadence: "/year" },
];

/** Lifetime is no longer sold, but gifted and earlier lifetime plans still show their name. */
const INTERVAL_LABELS: Record<PlanInterval, string> = { monthly: "Monthly", yearly: "Yearly", lifetime: "Lifetime" };

export const intervalLabel = (interval: PlanInterval) => INTERVAL_LABELS[interval] ?? interval;

export const PRICING_URL = "https://nootle.ai/pricing";
export const TRIAL_DAYS = 14;
export const REFERRAL_DISCOUNT_PERCENT = 30;
export const REFERRAL_REWARD_DAYS = 30;

/**
 * The sign-off added to recap emails Nootle drafts: the sender's invite link,
 * or nootle.ai before they sign in. Paid Pro sends unbranded, like share links.
 */
export function emailSignature(status: { paidPro: boolean; referral: { url: string } | null } | null): string {
  if (status?.paidPro) return "";
  return `\n\n--\nNotes by Nootle, the free AI notetaker for Mac: ${status?.referral?.url ?? "https://nootle.ai"}`;
}

export type ProFeatureId =
  | "live-assist"
  | "workflows"
  | "actions"
  | "commitments"
  | "brief"
  | "digest"
  | "coach"
  | "room"
  | "translate"
  | "ai-connector"
  | "share-branding";

export interface ProFeature {
  name: string;
  value: string;
  icon: LucideIcon;
}

export const PRO_FEATURES: Record<ProFeatureId, ProFeature> = {
  "live-assist": { name: "Live Assist", value: "Answers and reminders while the call is still going.", icon: MessageSquareText },
  workflows: { name: "Workflows", value: "Notes sent to Slack, Notion, Linear and more after each call.", icon: Workflow },
  actions: { name: "Ask Nootle actions", value: "Ask Nootle files the issue for you, straight from the chat.", icon: Zap },
  commitments: { name: "Commitment tracker", value: "Who promised what, and whether it happened.", icon: Handshake },
  brief: { name: "Pre-meeting brief", value: "Walk in knowing who's coming and what's still open.", icon: CalendarClock },
  digest: { name: "Daily digest recap", value: "Your day of meetings, read back in a few sentences.", icon: Newspaper },
  coach: { name: "Meeting Coach", value: "How you show up: talk share, questions, pace.", icon: Gauge },
  room: { name: "Ask the Room", value: "Answers in the voices of the people who said it.", icon: Radio },
  translate: { name: "Translate", value: "Read any meeting in your language.", icon: Languages },
  "ai-connector": { name: "AI connector", value: "Claude and ChatGPT read the meetings you share.", icon: Plug },
  "share-branding": { name: "Unbranded share links", value: "Share notes without “Made with Nootle”.", icon: Stamp },
};

export const PRO_FEATURE_IDS = Object.keys(PRO_FEATURES) as ProFeatureId[];

export const usd = (amount: number) => `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;

export const monthlyEquivalent = (p: PriceOption) => usd(Math.floor((p.price / 12) * 100) / 100);

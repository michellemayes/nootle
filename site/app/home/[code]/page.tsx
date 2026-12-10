import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlagValues } from "flags/react";
import { homeFlags, homeLayout } from "@/flags";
import { HOME_FLAG } from "@/lib/home-experiment";
import { CalmHome } from "@/components/home/CalmHome";
import { CurrentHome } from "@/components/home/CurrentHome";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Each variant renders once, on its first request, then serves from the cache. */
export async function generateStaticParams() {
  return [];
}

export default async function HomeVariant({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const layout = await homeLayout(code, homeFlags).catch(() => notFound());
  return (
    <>
      {layout === "calm" ? <CalmHome /> : <CurrentHome />}
      <FlagValues values={{ [HOME_FLAG]: layout }} />
    </>
  );
}

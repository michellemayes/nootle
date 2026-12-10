import { notFound } from "next/navigation";
import { HomeVariantPage } from "@/components/home/HomeVariantPage";
import { HOME_VARIANTS, isHomeVariant } from "@/lib/landing";

export const dynamicParams = false;

export function generateStaticParams() {
  return HOME_VARIANTS.map((variant) => ({ variant }));
}

export default async function Landing({ params }: { params: Promise<{ variant: string }> }) {
  const { variant } = await params;
  if (!isHomeVariant(variant)) notFound();
  return <HomeVariantPage variant={variant} />;
}

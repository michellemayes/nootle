import { FlagValues } from "flags/react";
import { ClassicHome } from "@/components/home/ClassicHome";
import { FocusHome } from "@/components/home/FocusHome";
import { HOME_FLAG, type HomeVariant } from "@/lib/landing";

const pages: Record<HomeVariant, () => React.JSX.Element> = { classic: ClassicHome, focus: FocusHome };

/** What `/` serves for each variant. FlagValues tags Web Analytics page views and events with the variant. */
export function HomeVariantPage({ variant }: { variant: HomeVariant }) {
  const Page = pages[variant];
  return (
    <>
      <Page />
      <FlagValues values={{ [HOME_FLAG]: variant }} />
    </>
  );
}

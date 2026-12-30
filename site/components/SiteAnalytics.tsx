"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import { isSharePage } from "@/lib/share-page";
import { trackConversion, type Conversion } from "@/components/track";
import { LANDING_COOKIE } from "@/lib/landing";

/** Clicks on any `<a data-track="Download" data-from="hero">` are recorded as conversions. */
function useTrackedClicks() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const el = (event.target as Element | null)?.closest<HTMLElement>("[data-track]");
      if (el && !isSharePage(location.pathname)) trackConversion(el.dataset.track as Conversion, el.dataset.from ? { from: el.dataset.from } : {});
    }
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
}

const GA_ID = "G-K64K8YZZ42";

/** Once loaded, gtag stays in the page; this flag stops every hit while a share page (its key is in the URL) is showing. */
function setGaDisabled(disabled: boolean) {
  (window as unknown as Record<string, boolean>)[`ga-disable-${GA_ID}`] = disabled;
}

export function SiteAnalytics() {
  const pathname = usePathname();
  useTrackedClicks();
  const sharePage = isSharePage(pathname);
  if (typeof window !== "undefined") setGaDisabled(sharePage);
  useEffect(() => setGaDisabled(sharePage), [sharePage]);
  if (sharePage) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
      <Script id="google-tag-manager" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          var landing = document.cookie.match(/(?:^|; )${LANDING_COOKIE}=([^;]*)/);
          if (landing) gtag('set', 'user_properties', { landing: landing[1] });
          gtag('config', '${GA_ID}', { page_location: location.origin + location.pathname + location.search });
        `}
      </Script>
      <Analytics beforeSend={(event) => (isSharePage(new URL(event.url).pathname) ? null : event)} />
    </>
  );
}

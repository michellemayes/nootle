"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import { analyticsLocation, isPrivatePage } from "@/lib/share-page";
import { trackConversion, type Conversion } from "@/components/track";
import { LANDING_COOKIE } from "@/lib/landing";

/** Clicks on any `<a data-track="Download" data-from="hero">` are recorded as conversions. */
function useTrackedClicks() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const el = (event.target as Element | null)?.closest<HTMLElement>("[data-track]");
      if (el && !isPrivatePage(location.pathname)) trackConversion(el.dataset.track as Conversion, el.dataset.from ? { from: el.dataset.from } : {});
    }
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
}

const GA_ID = "G-K64K8YZZ42";

/** Once loaded, gtag stays in the page; this flag stops every hit while a page with a secret in its URL is showing. */
function setGaDisabled(disabled: boolean) {
  (window as unknown as Record<string, boolean>)[`ga-disable-${GA_ID}`] = disabled;
}

export function SiteAnalytics() {
  const pathname = usePathname();
  useTrackedClicks();
  const privatePage = isPrivatePage(pathname);
  if (typeof window !== "undefined") setGaDisabled(privatePage);
  useEffect(() => setGaDisabled(privatePage), [privatePage]);
  useEffect(() => {
    const gtag = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
    gtag?.("set", { page_location: analyticsLocation(new URL(location.href)) });
  }, [pathname]);
  if (privatePage) return null;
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
          var kept = new URLSearchParams();
          new URLSearchParams(location.search).forEach(function (v, k) { if (k.indexOf('utm_') === 0) kept.append(k, v); });
          var page = location.origin + location.pathname + (kept.toString() ? '?' + kept : '');
          gtag('set', { page_location: page });
          gtag('config', '${GA_ID}', { page_location: page });
        `}
      </Script>
      <Analytics
        beforeSend={(event) => {
          const url = new URL(event.url);
          return isPrivatePage(url.pathname) ? null : { ...event, url: analyticsLocation(url) };
        }}
      />
    </>
  );
}

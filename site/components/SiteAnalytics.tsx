"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { track } from "@vercel/analytics";
import { Analytics } from "@vercel/analytics/next";
import { isSharePage } from "@/lib/share-page";
import { HOME_LAYOUTS, LAYOUT_COOKIE, isHomeLayout } from "@/lib/home-experiment";

const GA_ID = "G-K64K8YZZ42";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

function homeLayout() {
  const value = document.cookie.match(new RegExp(`(?:^|; )${LAYOUT_COOKIE}=([^;]*)`))?.[1];
  return isHomeLayout(value) ? value : undefined;
}

/** Clicks on any `[data-track]` element become a `<name>_click` event in both Vercel and Google Analytics. */
function useClickTracking(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onClick = (event: MouseEvent) => {
      const el = (event.target as Element | null)?.closest<HTMLElement>("[data-track]");
      if (!el?.dataset.track) return;
      const name = `${el.dataset.track}_click`;
      const location = el.dataset.trackLocation ?? "";
      const layout = homeLayout();
      track(name, { location, path: window.location.pathname });
      window.gtag?.("event", name, { location, home_layout: layout ?? "none" });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [enabled]);
}

export function SiteAnalytics() {
  const pathname = usePathname();
  const share = isSharePage(pathname);
  useClickTracking(!share);
  if (share) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
      <Script id="google-tag-manager" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          var layout = document.cookie.match(/(?:^|; )${LAYOUT_COOKIE}=(${HOME_LAYOUTS.join("|")})/);
          if (layout) gtag('set', 'user_properties', { home_layout: layout[1] });
          gtag('config', '${GA_ID}');
        `}
      </Script>
      <Analytics beforeSend={(event) => (isSharePage(new URL(event.url).pathname) ? null : event)} />
    </>
  );
}

"use client";

import { useEffect, useSyncExternalStore } from "react";

const noop = () => () => {};
const isMacDesktop = () => /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2;

/** Starts the download once on a Mac, after the page view has been counted. Elsewhere, says where to open it. */
export function StartDownload({ url, className }: { url: string; className: string }) {
  const mac = useSyncExternalStore(noop, isMacDesktop, () => null);

  useEffect(() => {
    if (!mac || !url.endsWith(".dmg")) return;
    const id = setTimeout(() => window.location.assign(url), 600);
    return () => clearTimeout(id);
  }, [mac, url]);

  if (mac === false) {
    return <p className="text-[var(--color-text-secondary)]">Open this page on your Mac to download.</p>;
  }
  return (
    <a href={url} className={className}>
      Download didn&apos;t start? Try again
    </a>
  );
}

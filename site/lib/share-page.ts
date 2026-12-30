/** Share pages carry a decryption key in their URL, so they're never tracked or reported. */
export const isSharePage = (path: string) => path.startsWith("/s/");

/** Pages whose URL carries a secret: a share key, a sign-in state, an email address, an OAuth request. */
const PRIVATE_PREFIXES = ["/s/", "/oauth/", "/signin/app", "/signin/check-email", "/signin/confirm"];
export const isPrivatePage = (path: string) => PRIVATE_PREFIXES.some((p) => path === p.replace(/\/$/, "") || path.startsWith(p));

/** What analytics may see of a URL: the page, and campaign tags only. */
export function analyticsLocation(url: URL): string {
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) if (key.startsWith("utm_")) kept.append(key, value);
  const query = kept.toString();
  return `${url.origin}${url.pathname}${query ? `?${query}` : ""}`;
}

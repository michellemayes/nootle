import { RELEASES_URL } from "@/components/site-config";

const LATEST = "https://api.github.com/repos/michellemayes/nootle/releases/latest";

/** The newest release's .dmg, or the releases page if GitHub can't be reached. Cached for an hour. */
export async function latestDmg(): Promise<{ url: string; version?: string }> {
  try {
    const res = await fetch(LATEST, {
      headers: { Accept: "application/vnd.github+json" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return { url: RELEASES_URL };
    const release: { tag_name?: string; assets?: { name: string; browser_download_url: string }[] } = await res.json();
    const dmg = release.assets?.find((asset) => asset.name.endsWith(".dmg"));
    return dmg ? { url: dmg.browser_download_url, version: release.tag_name } : { url: RELEASES_URL };
  } catch {
    return { url: RELEASES_URL };
  }
}

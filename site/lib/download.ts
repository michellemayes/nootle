export const RELEASES_URL = "https://github.com/michellemayes/nootle/releases";

/** The latest Apple Silicon DMG, read from the updater's latest.json; the releases page if that fails. */
export async function latestRelease(
  fetchJson: (url: string) => Promise<Response> = (url) => fetch(url, { next: { revalidate: 600 } }),
): Promise<{ url: string; version?: string }> {
  try {
    const res = await fetchJson(`${RELEASES_URL}/latest/download/latest.json`);
    const { version } = (await res.json()) as { version?: unknown };
    if (res.ok && typeof version === "string" && /^\d+\.\d+\.\d+[\w.-]*$/.test(version)) {
      return { url: `${RELEASES_URL}/download/v${version}/Nootle_${version}_aarch64.dmg`, version };
    }
  } catch {}
  return { url: RELEASES_URL };
}

export const RELEASES_URL = "https://github.com/michellemayes/nootle/releases";

/** The latest Apple Silicon DMG, read from the updater's latest.json; the releases page if that fails. */
export async function latestDownloadUrl(fetchJson: (url: string) => Promise<Response> = (url) => fetch(url, { next: { revalidate: 600 } })) {
  try {
    const res = await fetchJson(`${RELEASES_URL}/latest/download/latest.json`);
    const { version } = (await res.json()) as { version?: unknown };
    if (res.ok && typeof version === "string" && /^\d+\.\d+\.\d+[\w.-]*$/.test(version)) {
      return `${RELEASES_URL}/download/v${version}/Nootle_${version}_aarch64.dmg`;
    }
  } catch {}
  return RELEASES_URL;
}

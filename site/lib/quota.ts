import { blobKV, type KV } from "@/lib/kv";
import { reportSignal } from "@/lib/abuse";

/**
 * Bytes anyone may upload to shares and connectors in one UTC day, across
 * every server instance. Uploads need no account, so this caps what a flood
 * can add to the Blob store (and its bill) whatever addresses it comes from.
 */
export const DAILY_UPLOAD_BYTES = 1024 ** 3;
const TRIES = 5;

const dayKey = (now: Date) => `quota/uploads-${now.toISOString().slice(0, 10)}.json`;

/** Counts `bytes` against today's budget: false when it's spent, or too busy to count. */
export async function claimUpload(bytes: number, kv: KV = blobKV, now = new Date()): Promise<boolean> {
  const key = dayKey(now);
  for (let i = 0; i < TRIES; i++) {
    const current = await kv.getVersioned<{ bytes: number }>(key);
    const used = current?.value.bytes ?? 0;
    if (used + bytes > DAILY_UPLOAD_BYTES) {
      reportSignal("upload-quota");
      return false;
    }
    const next = { bytes: used + bytes };
    if (current ? await kv.putIfVersion(key, next, current.version) : await kv.putIfAbsent(key, next)) return true;
  }
  return false;
}

export const quotaRefused = () =>
  Response.json({ error: "Sharing is busy right now. Try again later." }, { status: 503, headers: { "Retry-After": "3600" } });

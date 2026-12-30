import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

export interface KV {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown): Promise<void>;
  /** Writes only if `key` is new; false when it already exists. */
  putIfAbsent(key: string, value: unknown): Promise<boolean>;
  /** The value with a version that `putIfVersion` checks. */
  getVersioned<T>(key: string): Promise<{ value: T; version: string } | null>;
  /** Writes only if `key` is still at `version`; false when another write came first. */
  putIfVersion(key: string, value: unknown, version: string): Promise<boolean>;
}

const blobPut = (key: string, value: unknown, allowOverwrite: boolean, ifMatch?: string) =>
  put(key, JSON.stringify(value), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite,
    contentType: "application/json",
    ...(ifMatch ? { ifMatch } : {}),
  });

export const blobKV: KV = {
  async get<T>(key: string) {
    const result = await get(key, { access: "private", useCache: false });
    if (!result) return null;
    return JSON.parse(await new Response(result.stream).text()) as T;
  },
  async put(key, value) {
    await blobPut(key, value, true);
  },
  async putIfAbsent(key, value) {
    try {
      await blobPut(key, value, false);
      return true;
    } catch (error) {
      if (await blobKV.get(key)) return false;
      throw error;
    }
  },
  async getVersioned<T>(key: string) {
    const result = await get(key, { access: "private", useCache: false });
    if (!result) return null;
    const value = JSON.parse(await new Response(result.stream).text()) as T;
    return { value, version: result.blob.etag };
  },
  async putIfVersion(key, value, version) {
    try {
      await blobPut(key, value, true, version);
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw error;
    }
  },
};

export function memoryKV(map = new Map<string, string>()): KV {
  const versions = new Map<string, number>();
  const bump = (key: string) => versions.set(key, (versions.get(key) ?? 0) + 1);
  return {
    async get<T>(key: string) {
      const value = map.get(key);
      return value === undefined ? null : (JSON.parse(value) as T);
    },
    async put(key, value) {
      map.set(key, JSON.stringify(value));
      bump(key);
    },
    async putIfAbsent(key, value) {
      if (map.has(key)) return false;
      map.set(key, JSON.stringify(value));
      bump(key);
      return true;
    },
    async getVersioned<T>(key: string) {
      const value = map.get(key);
      return value === undefined ? null : { value: JSON.parse(value) as T, version: String(versions.get(key) ?? 0) };
    },
    async putIfVersion(key, value, version) {
      if (String(versions.get(key) ?? 0) !== version) return false;
      map.set(key, JSON.stringify(value));
      bump(key);
      return true;
    },
  };
}

import { createHash, randomBytes, randomInt } from "node:crypto";
import {
  MAGIC_LINK_COOLDOWN_SECONDS,
  REFERRAL_ALPHABET,
  REFERRAL_CODE,
  type Account,
  type RevokedSession,
} from "@/lib/account/types";
import { blobKV, memoryKV, type KV } from "@/lib/kv";

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
const emailHash = (email: string) => createHash("sha256").update(normalizeEmail(email)).digest("hex");
const emailKey = (email: string) => `account-emails/${emailHash(email)}.json`;
const magicKey = (email: string) => `magic-links/${emailHash(email)}.json`;
const accountKey = (id: string) => `accounts/${id}.json`;
const codeKey = (code: string) => `referral-codes/${code}.json`;
const polarKey = (customerId: string) => `polar-customers/${customerId}.json`;

const ACCOUNT_ID = /^[A-Za-z0-9_-]{16}$/;
const POLAR_ID = /^[A-Za-z0-9-]{1,64}$/;

const MAX_WRITE_ATTEMPTS = 5;
const HOUR_MS = 60 * 60 * 1000;
const MAGIC_LINKS_PER_HOUR = 10;

const mergeRevoked = (a: RevokedSession[] = [], b: RevokedSession[] = []) => {
  const byId = new Map([...a, ...b].map((r) => [r.id, r]));
  return [...byId.values()];
};

const referralCode = () => Array.from({ length: 8 }, () => REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)]).join("");

export function accountStore(kv: KV) {
  async function byIndex(key: string): Promise<Account | null> {
    const entry = await kv.get<{ id: string }>(key);
    return entry ? getAccount(entry.id) : null;
  }

  async function getAccount(id: string): Promise<Account | null> {
    if (typeof id !== "string" || !ACCOUNT_ID.test(id)) return null;
    return kv.get<Account>(accountKey(id));
  }

  const isCode = (code: string) => typeof code === "string" && REFERRAL_CODE.test(code);
  const findByEmail = (email: string) => byIndex(emailKey(email));
  const findByReferralCode = (code: string) => (isCode(code) ? byIndex(codeKey(code)) : Promise.resolve(null));
  const findByPolarCustomer = (customerId: string) =>
    typeof customerId === "string" && POLAR_ID.test(customerId) ? byIndex(polarKey(customerId)) : Promise.resolve(null);

  /**
   * Reads the account, applies `change`, and writes it only if no other write
   * landed in between, retrying otherwise. Every account write goes through
   * here, so a webhook can't undo "sign out every Mac" and the other way round.
   */
  async function updateAccount(id: string, change: (account: Account) => void | Promise<void>): Promise<Account | null> {
    if (typeof id !== "string" || !ACCOUNT_ID.test(id)) return null;
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
      const current = await kv.getVersioned<Account>(accountKey(id));
      if (!current) return null;
      const account = current.value;
      await change(account);
      if (await kv.putIfVersion(accountKey(id), account, current.version)) {
        if (account.polarCustomerId && POLAR_ID.test(account.polarCustomerId)) {
          await kv.put(polarKey(account.polarCustomerId), { id: account.id });
        }
        return account;
      }
    }
    throw new Error("The account changed too often to save; try again");
  }

  /**
   * Writes `account` as it is, keeping whichever sign-outs the stored copy
   * has that this one missed. Prefer `updateAccount`.
   */
  async function saveAccount(account: Account): Promise<void> {
    const saved = await updateAccount(account.id, (stored) => {
      const deviceVersion = Math.max(stored.deviceVersion, account.deviceVersion);
      const revokedSessions = mergeRevoked(stored.revokedSessions, account.revokedSessions);
      Object.assign(stored, account, { deviceVersion, revokedSessions });
    });
    if (!saved) await kv.put(accountKey(account.id), account);
    Object.assign(account, saved ?? {});
  }

  async function reserveCode(id: string): Promise<string> {
    let code = referralCode();
    while (!(await kv.putIfAbsent(codeKey(code), { id }))) code = referralCode();
    return code;
  }

  /** A new account for `email`, or the existing one. An unknown `referredBy` is dropped. */
  async function createAccount({ email, referredBy }: { email: string; referredBy?: string }): Promise<Account> {
    const existing = await findByEmail(email);
    if (existing) return existing;

    const id = randomBytes(12).toString("base64url");
    const [code, referrer] = await Promise.all([
      reserveCode(id),
      referredBy ? findByReferralCode(referredBy) : null,
    ]);
    const now = new Date().toISOString();
    const account: Account = {
      id,
      email: normalizeEmail(email),
      createdAt: now,
      referralCode: code,
      referredBy: referrer ? referrer.referralCode : undefined,
      plan: { tier: "free" },
      referrals: [],
      processedOrders: [],
      deviceVersion: 1,
    };
    await kv.put(accountKey(id), account);
    if (!(await kv.putIfAbsent(emailKey(email), { id }))) {
      // Signed up twice at once: the other request's account wins.
      const winner = await findByEmail(email);
      if (winner) return winner;
      await kv.put(emailKey(email), { id });
    }
    if (referrer) {
      referrer.referrals.push({ accountId: id, joinedAt: now });
      await saveAccount(referrer);
    }
    return account;
  }

  return {
    getAccount,
    findByEmail,
    findByReferralCode,
    findByPolarCustomer,
    createAccount,
    saveAccount,
    updateAccount,
    async referralCodeExists(code: string): Promise<boolean> {
      return isCode(code) && (await kv.get(codeKey(code))) !== null;
    },
    /** Marks a sign-in link used: true only the first time, so a link signs in once. */
    async useMagicLink(nonce: string | undefined): Promise<boolean> {
      if (!nonce || !/^[A-Za-z0-9_-]{22}$/.test(nonce)) return false;
      return kv.putIfAbsent(`magic-links/used/${nonce}.json`, { usedAt: new Date().toISOString() });
    },
    /**
     * Claims one sign-in email to `email`: the answer is 0 when it may be sent
     * now, else how many ms to wait. Checked and recorded in one conditional
     * write, so parallel requests can't both pass the cooldown, and capped
     * per hour across every caller.
     */
    async claimMagicLink(email: string, now = Date.now()): Promise<number> {
      const key = magicKey(email);
      const current = await kv.getVersioned<{ sentAt?: number; sends?: number[] }>(key);
      const sends = (current?.value.sends ?? (current?.value.sentAt ? [current.value.sentAt] : [])).filter(
        (t) => t > now - HOUR_MS,
      );
      const last = Math.max(0, ...sends);
      const cooldown = last + MAGIC_LINK_COOLDOWN_SECONDS * 1000 - now;
      if (cooldown > 0) return cooldown;
      if (sends.length >= MAGIC_LINKS_PER_HOUR) return Math.min(...sends) + HOUR_MS - now;
      const next = { sends: [...sends, now] };
      const won = current ? await kv.putIfVersion(key, next, current.version) : await kv.putIfAbsent(key, next);
      return won ? 0 : MAGIC_LINK_COOLDOWN_SECONDS * 1000;
    },
  };
}

export type AccountStore = ReturnType<typeof accountStore>;

/** Blob in a deploy, memory otherwise (on globalThis so `next dev`'s bundles share it). */
export function defaultStore(): AccountStore {
  const holder = globalThis as { nootleAccountStore?: AccountStore };
  return (holder.nootleAccountStore ??= accountStore(process.env.BLOB_READ_WRITE_TOKEN ? blobKV : memoryKV()));
}

export const getAccount = (id: string) => defaultStore().getAccount(id);
export const referralCodeExists = (code: string) => defaultStore().referralCodeExists(code);
export const createAccount = (input: { email: string; referredBy?: string }) => defaultStore().createAccount(input);
export const saveAccount = (account: Account) => defaultStore().saveAccount(account);
export const updateAccount = (id: string, change: (account: Account) => void | Promise<void>) =>
  defaultStore().updateAccount(id, change);

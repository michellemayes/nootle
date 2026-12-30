import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { open, seal } from "@/lib/account/seal";
import { getAccount, updateAccount } from "@/lib/account/store";
import { SESSION_COOKIE, isRevoked, type Account } from "@/lib/account/types";
import { bearer } from "@/lib/shares";

const SESSION_SECONDS = 180 * 24 * 60 * 60;
/** Past this many, signing out one more Mac signs them all out instead. */
const MAX_REVOKED = 500;

interface Grant {
  accountId: string;
  v: number;
  /** Names this session or Mac, so signing out revokes it on the server too. */
  sid?: string;
}

const newSessionId = () => randomBytes(16).toString("base64url");

async function accountFor(grant: Grant | null): Promise<Account | null> {
  if (!grant) return null;
  const account = await getAccount(grant.accountId);
  return account && account.deviceVersion === grant.v && !isRevoked(account, grant.sid) ? account : null;
}

async function currentGrant(device: boolean): Promise<{ kind: "device" | "session"; grant: Grant | null }> {
  if (device) {
    const token = bearer(await headers());
    if (token) return { kind: "device", grant: open<Grant>("device", token) };
  }
  return { kind: "session", grant: open<Grant>("session", (await cookies()).get(SESSION_COOKIE)?.value) };
}

const currentAccount = cache(async (device: boolean): Promise<Account | null> => accountFor((await currentGrant(device)).grant));

/**
 * Revokes the session or Mac token this request carries, so a copy of it
 * stops working too. A grant from before session ids can't be named, so it
 * stays valid until it expires or every Mac is signed out.
 */
export async function revokeCurrentSession({ device }: { device: boolean }, now = Date.now()): Promise<void> {
  const { kind, grant } = await currentGrant(device);
  if (!grant?.sid) return;
  const until = kind === "session" ? now + SESSION_SECONDS * 1000 : null;
  await updateAccount(grant.accountId, (account) => {
    const live = (account.revokedSessions ?? []).filter((r) => r.until === null || r.until > now);
    if (live.length >= MAX_REVOKED) {
      account.deviceVersion += 1;
      account.revokedSessions = [];
      return;
    }
    account.revokedSessions = [...live, { id: grant.sid!, until }];
  });
}

/** The Nootle app's device token wins over the session cookie; `{ device: false }` accepts only a browser session. */
export const getCurrentAccount = ({ device = true }: { device?: boolean } = {}) => currentAccount(device);

/** Never expires, but signing out every Mac revokes it. */
export const mintDeviceToken = (account: Account) =>
  seal("device", { accountId: account.id, v: account.deviceVersion, sid: newSessionId() } satisfies Grant);

export async function setSessionCookie(account: Account): Promise<void> {
  const grant: Grant = { accountId: account.id, v: account.deviceVersion, sid: newSessionId() };
  (await cookies()).set(SESSION_COOKIE, seal("session", grant, SESSION_SECONDS), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

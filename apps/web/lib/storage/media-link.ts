import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived signed links to an item's film or cover, for agents on other
 * machines (reviewers need to watch the film). HMAC over item, kind and expiry
 * with the server's encryption key; nothing else is readable with a link.
 */
export type MediaKind = "video" | "cover";
const secret = (s?: string) => s ?? process.env.SHOPIFY_ENCRYPTION_KEY ?? "";
const mac = (item: string, kind: MediaKind, exp: number, s?: string) => createHmac("sha256", `media-link:${secret(s)}`).update(`${item}.${kind}.${exp}`).digest("base64url");

export function signMediaLink(item: string, kind: MediaKind, ttlSeconds = 3600, now = Date.now(), s?: string): { exp: number; sig: string } {
  if (!secret(s)) throw new Error("Signing key is not set.");
  const exp = Math.floor(now / 1000) + ttlSeconds;
  return { exp, sig: mac(item, kind, exp, s) };
}

export function verifyMediaLink(item: string, kind: string, exp: string | null, sig: string | null, now = Date.now(), s?: string): boolean {
  if (!secret(s) || !exp || !sig || (kind !== "video" && kind !== "cover")) return false;
  const e = Number(exp);
  if (!Number.isInteger(e) || e * 1000 < now || e * 1000 > now + 86_400_000) return false;
  const want = Buffer.from(mac(item, kind, e, s));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

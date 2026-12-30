import "server-only";

import { promises as dns } from "node:dns";

import { mailHostVerdict, type MailHost } from "./rules";

/**
 * Can this address's domain receive mail? Cold outreach needs a real MX
 * record: a domain with only an A record is almost always a web host that
 * does not take mail (it bounced in December 2026), so A-only is refused.
 */
export async function mailHostOf(email: string): Promise<MailHost> {
  const domain = email.split("@")[1]?.trim().toLowerCase();
  if (!domain) return { ok: false, reason: "no domain in the address" };
  try {
    const mx = await Promise.race([dns.resolveMx(domain), new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), 5000))]);
    return mailHostVerdict(domain, { mx: mx.map((m) => m.exchange) });
  } catch (e) {
    return mailHostVerdict(domain, { error: (e as { code?: string }).code ?? "ERROR" });
  }
}

import "server-only";

import { listAllConnectionsOf, listConnections, patchConnectionConfig, type ConnectionRow } from "@kit/database";

import { env } from "@kit/shared/env";

import { decryptSecret } from "@/lib/shopify/crypto";

import { ComposioError, fetchGmail, listGmailAccounts, replyGmail, sendGmail, type GmailMessage } from "./composio";
import { settingsOf, type SendSettings } from "./rules";
import { SmtpError, sendSmtp } from "./smtp";

/**
 * A workspace's mailboxes: the one outreach is sent from (SMTP with an app
 * password, else the Composio Gmail account) and the one replies are read
 * from (Composio Gmail). Secrets are decrypted only here.
 */

export type Sender = { conn: ConnectionRow; via: "smtp" | "composio"; email: string; settings: SendSettings };
export type Mailboxes = { sender: Sender | null; reader: ConnectionRow | null };

export class MailError extends Error {}

const emailOf = (c: ConnectionRow) => String((c.config as { email?: string }).email ?? c.label ?? "").toLowerCase();

function pick(conns: ConnectionRow[]): Mailboxes {
  const smtp = conns.find((c) => c.provider === "smtp");
  const comp = conns.find((c) => c.provider === "composio");
  const s = smtp ?? comp;
  return {
    sender: s ? { conn: s, via: s.provider === "smtp" ? "smtp" : "composio", email: emailOf(s), settings: settingsOf(s.config) } : null,
    reader: comp ?? null,
  };
}

export async function mailboxesOf(userId: string, workspaceId: string): Promise<Mailboxes> {
  const conns = await listConnections(userId, { workspaceId });
  return pick(conns.filter((c) => c.provider === "smtp" || c.provider === "composio"));
}

/** Every workspace that has a mailbox, for the scheduled jobs. */
export async function allMailboxes(): Promise<{ userId: string; workspaceId: string; boxes: Mailboxes }[]> {
  const all = [...(await listAllConnectionsOf("smtp")), ...(await listAllConnectionsOf("composio"))];
  const by = new Map<string, ConnectionRow[]>();
  for (const c of all) {
    if (!c.workspaceId) continue;
    const k = `${c.userId}|${c.workspaceId}`;
    by.set(k, [...(by.get(k) ?? []), c]);
  }
  return [...by.entries()].map(([k, conns]) => {
    const [userId, workspaceId] = k.split("|") as [string, string];
    return { userId, workspaceId, boxes: pick(conns) };
  });
}

const secretOf = (c: ConnectionRow) => {
  if (c.secret) return decryptSecret(c.secret);
  // Composio Gmail connected with the server's own key.
  if (c.provider === "composio" && env.COMPOSIO_API_KEY) return env.COMPOSIO_API_KEY;
  throw new MailError("This mailbox has no stored password or key. Connect it again.");
};
const account = (c: ConnectionRow) => {
  const cfg = c.config as { accountId?: string; userId?: string };
  return { id: cfg.accountId ?? c.externalId ?? "", userId: cfg.userId ?? "default" };
};

export type SentMail = { messageId: string; threadId: string | null; verified: boolean };

/**
 * Sends one mail. Throws MailError with a readable message. "verified" means
 * the provider confirmed it: Gmail put it in Sent, or the SMTP server
 * accepted this recipient. Where Gmail does not return the thread, it is
 * looked up in Sent (needed for follow-ups in the same thread).
 */
export async function sendMail(s: Sender, m: { to: string; subject: string; html: string; text: string }): Promise<SentMail> {
  try {
    if (s.via === "smtp") {
      const c = s.conn.config as { email: string; fromName: string | null; host: string; port: number };
      const r = await sendSmtp({ email: c.email, fromName: c.fromName ?? null, host: c.host, port: Number(c.port) }, secretOf(s.conn), {
        ...m,
        unsubscribe: `mailto:${c.email}?subject=unsubscribe`,
      });
      return { messageId: r.messageId, threadId: r.messageId, verified: r.accepted };
    }
    const r = await sendGmail(secretOf(s.conn), account(s.conn), { to: m.to, subject: m.subject, html: m.html });
    let threadId = r.threadId;
    let verified = r.labelIds.includes("SENT");
    if (!threadId || !verified) {
      const found = (await fetchGmail(secretOf(s.conn), account(s.conn), `in:sent to:${m.to} newer_than:1d`, 5).catch(() => [])).find((x) => x.subject === m.subject);
      if (found) {
        threadId = threadId ?? found.threadId;
        verified = true;
      }
    }
    return { messageId: r.id ?? `composio-${Date.now()}`, threadId, verified };
  } catch (err) {
    if (err instanceof SmtpError || err instanceof ComposioError) throw new MailError(err.message);
    throw err;
  }
}

/** A follow-up in the first mail's thread. threadId = Gmail thread id, or the first Message-ID for SMTP. */
export async function sendReply(s: Sender, m: { to: string; subject: string; text: string; threadId: string }): Promise<SentMail> {
  try {
    if (s.via === "smtp") {
      const c = s.conn.config as { email: string; fromName: string | null; host: string; port: number };
      const r = await sendSmtp({ email: c.email, fromName: c.fromName ?? null, host: c.host, port: Number(c.port) }, secretOf(s.conn), {
        to: m.to,
        subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
        text: m.text,
        unsubscribe: `mailto:${c.email}?subject=unsubscribe`,
        inReplyTo: m.threadId,
      });
      return { messageId: r.messageId, threadId: m.threadId, verified: r.accepted };
    }
    const r = await replyGmail(secretOf(s.conn), account(s.conn), { to: m.to, threadId: m.threadId, text: m.text });
    return { messageId: r.id ?? `composio-${Date.now()}`, threadId: r.threadId ?? m.threadId, verified: r.labelIds.includes("SENT") || !!r.id };
  } catch (err) {
    if (err instanceof SmtpError || err instanceof ComposioError) throw new MailError(err.message);
    throw err;
  }
}

/** Is the Composio Gmail account still usable? Null = fine, else a reason. */
export async function mailboxProblem(s: Sender): Promise<string | null> {
  if (s.via !== "composio") return null;
  try {
    const list = await listGmailAccounts(secretOf(s.conn));
    return list.some((a) => a.id === account(s.conn).id) ? null : "the Gmail connection in Composio is no longer active (reconnect it)";
  } catch (err) {
    return err instanceof ComposioError || err instanceof MailError ? err.message : null;
  }
}

export async function readMail(reader: ConnectionRow, query: string, max = 50): Promise<GmailMessage[]> {
  try {
    return await fetchGmail(secretOf(reader), account(reader), query, max);
  } catch (err) {
    if (err instanceof ComposioError) throw new MailError(err.message);
    throw err;
  }
}

export async function saveSendSettings(conn: ConnectionRow, s: SendSettings): Promise<void> {
  // Changing the settings by hand also clears an automatic pause.
  await patchConnectionConfig(conn.id, { auto: s.mode, dailyCap: s.dailyCap, paused: null, failuresInRow: 0, holdsInRow: 0 });
}

export async function noteReaderRun(conn: ConnectionRow, patch: Record<string, unknown>): Promise<void> {
  await patchConnectionConfig(conn.id, patch);
}

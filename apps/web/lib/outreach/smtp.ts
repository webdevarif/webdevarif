import "server-only";

import nodemailer from "nodemailer";

/**
 * Sending through the owner's own mailbox (SMTP + app password). The
 * password is decrypted only here and never leaves the server.
 */

export type SmtpConfig = { email: string; fromName: string | null; host: string; port: number };

export class SmtpError extends Error {}

/** Gmail unless told otherwise; 465 = TLS from the start, anything else = STARTTLS. */
export function smtpConfigFrom(fields: Record<string, string>): SmtpConfig {
  const email = (fields.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new SmtpError("That email address does not look right.");
  const host = (fields.host ?? "").trim() || (/@(gmail|googlemail)\.com$/.test(email) ? "smtp.gmail.com" : "");
  if (!host) throw new SmtpError("Give the SMTP server (for Gmail and Google Workspace: smtp.gmail.com).");
  const port = Number((fields.port ?? "").trim() || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SmtpError("The port must be a number such as 465 or 587.");
  return { email, fromName: (fields.fromName ?? "").trim() || null, host, port };
}

function transport(cfg: SmtpConfig, password: string) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.email, pass: password.replace(/\s+/g, "") },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 60_000,
  });
}

function readable(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  if (e.code === "EAUTH" || e.responseCode === 535 || e.responseCode === 534) {
    return "The mail server refused the login. Use an app password (not your normal password) and check 2-Step Verification is on.";
  }
  if (e.code === "EDNS" || /ENOTFOUND|EAI_AGAIN/.test(e.message ?? "")) return "Could not find that mail server. Check the SMTP server name.";
  if (e.code === "ETIMEDOUT" || e.code === "ECONNECTION" || e.code === "ESOCKET") return "Could not reach the mail server. Check the server and port.";
  return (e.message ?? "Sending failed.").slice(0, 300);
}

/** Logs in without sending anything. */
export async function verifySmtp(cfg: SmtpConfig, password: string): Promise<void> {
  try {
    await transport(cfg, password).verify();
  } catch (err) {
    throw new SmtpError(readable(err));
  }
}

export async function sendSmtp(
  cfg: SmtpConfig,
  password: string,
  m: { to: string; subject: string; html?: string; text: string; unsubscribe: string; inReplyTo?: string },
): Promise<{ messageId: string; accepted: boolean }> {
  try {
    const info = await transport(cfg, password).sendMail({
      from: cfg.fromName ? { name: cfg.fromName, address: cfg.email } : cfg.email,
      to: m.to,
      subject: m.subject,
      ...(m.html ? { html: m.html } : {}),
      text: m.text,
      headers: { "List-Unsubscribe": `<${m.unsubscribe}>` },
      ...(m.inReplyTo ? { inReplyTo: m.inReplyTo, references: m.inReplyTo } : {}),
    });
    const accepted = (info.accepted ?? []).map((a) => String(typeof a === "string" ? a : a.address).toLowerCase());
    return { messageId: info.messageId, accepted: accepted.includes(m.to.toLowerCase()) };
  } catch (err) {
    throw new SmtpError(readable(err));
  }
}

// Outgoing mail. With EMAIL_PROVIDER=smtp plus SMTP_* variables, codes are
// delivered through the configured relay (Brevo in production). Without a
// provider, sends fall back to an in-process dev mailbox and report an
// honest "not configured" state instead of pretending to deliver.
//
// Every send is also recorded in the dev mailbox (readable by tests via
// takeLastMailboxCode); nothing exposes the mailbox over HTTP. Transport
// failures never throw: they log loudly (addresses redacted) and report
// { sent: false } so account flows keep working.

import nodemailer from "nodemailer";

export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  code?: string;
};

type MailboxEntry = OutgoingMail & { at: string };

const mailbox: MailboxEntry[] = [];
const MAX_MAILBOX = 50;

export function smtpSettings(): { host: string; port: number; username: string; password: string; from: string } | null {
  const host = (process.env.SMTP_HOST ?? "").trim();
  const port = Number(process.env.SMTP_PORT ?? 587);
  const username = (process.env.SMTP_USERNAME ?? "").trim();
  const password = (process.env.SMTP_PASSWORD ?? "").trim();
  const from = (process.env.EMAIL_FROM ?? "").trim();
  if (!host || !Number.isFinite(port) || port <= 0 || !username || !password || !from) return null;
  return { host, port: Math.floor(port), username, password, from };
}

export function isMailConfigured(): boolean {
  return process.env.EMAIL_PROVIDER === "smtp" && smtpSettings() !== null;
}

function redactAddresses(value: string): string {
  return value.replace(/[\w.+-]+@[\w.-]+/g, "[redacted]");
}

export async function sendMail(mail: OutgoingMail): Promise<{ sent: boolean; reason: string }> {
  mailbox.push({ ...mail, at: new Date().toISOString() });
  while (mailbox.length > MAX_MAILBOX) mailbox.shift();
  if (process.env.HAMI_DEV_MAILBOX_LOG === "true" && process.env.NODE_ENV !== "production") {
    console.info(`[DevMailbox] to=${mail.to} subject=${mail.subject} code=${mail.code ?? "-"}`);
  }
  if (process.env.EMAIL_PROVIDER !== "smtp") return { sent: false, reason: "not_configured" };
  const settings = smtpSettings();
  if (!settings) return { sent: false, reason: "not_configured" };
  try {
    const transporter = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      requireTLS: true,
      auth: { user: settings.username, pass: settings.password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    const info = await transporter.sendMail({ from: settings.from, to: mail.to, subject: mail.subject, text: mail.text });
    transporter.close();
    const accepted = (info.accepted as unknown[])?.length ?? 0;
    if (accepted < 1) {
      console.error("[Mailer] relay accepted no recipients");
      return { sent: false, reason: "not_accepted" };
    }
    return { sent: true, reason: "sent" };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[Mailer] send failed: ${redactAddresses(detail).slice(0, 200)}`);
    return { sent: false, reason: "send_failed" };
  }
}

/** Test/dev hook: drains the newest mailbox code for an address. Never exposed over HTTP. */
export function takeLastMailboxCode(to: string): string | null {
  for (let i = mailbox.length - 1; i >= 0; i -= 1) {
    if (mailbox[i].to.toLowerCase() === to.toLowerCase() && mailbox[i].code) {
      const code = mailbox[i].code as string;
      mailbox.splice(i, 1);
      return code;
    }
  }
  return null;
}

export function __clearMailbox(): void {
  mailbox.length = 0;
}

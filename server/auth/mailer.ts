// Outgoing mail. v1 has no SMTP/ESP credentials, so verification and reset
// codes land in an in-process dev mailbox (readable by tests via
// takeLastMailboxCode) and are echoed to the console ONLY when the operator
// explicitly sets HAMI_DEV_MAILBOX_LOG=true. Every send reports whether a
// real email went out so callers can return honest "not configured" states.

export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  code?: string;
};

type MailboxEntry = OutgoingMail & { at: string };

const mailbox: MailboxEntry[] = [];
const MAX_MAILBOX = 50;

export function isMailConfigured(): boolean {
  return Boolean(process.env.EMAIL_PROVIDER && process.env.EMAIL_PROVIDER !== "none");
}

export async function sendMail(mail: OutgoingMail): Promise<{ sent: boolean; reason: string }> {
  mailbox.push({ ...mail, at: new Date().toISOString() });
  while (mailbox.length > MAX_MAILBOX) mailbox.shift();
  if (process.env.HAMI_DEV_MAILBOX_LOG === "true" && process.env.NODE_ENV !== "production") {
    console.info(`[DevMailbox] to=${mail.to} subject=${mail.subject} code=${mail.code ?? "-"}`);
  }
  if (!isMailConfigured()) return { sent: false, reason: "not_configured" };
  return { sent: false, reason: `provider_${process.env.EMAIL_PROVIDER}_not_implemented` };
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

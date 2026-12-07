import { afterEach, describe, expect, it } from "vitest";
import { __clearMailbox, isMailConfigured, sendMail, smtpSettings, takeLastMailboxCode } from "../server/auth/mailer";

const savedEnv = { ...process.env };

afterEach(() => {
  for (const key of ["EMAIL_PROVIDER", "SMTP_HOST", "SMTP_PORT", "SMTP_USERNAME", "SMTP_PASSWORD", "EMAIL_FROM"] as const) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  __clearMailbox();
});

describe("mail configuration", () => {
  it("reports unconfigured without a complete SMTP setup", () => {
    delete process.env.EMAIL_PROVIDER;
    expect(isMailConfigured()).toBe(false);
    expect(smtpSettings()).toBeNull();
    process.env.EMAIL_PROVIDER = "smtp";
    expect(isMailConfigured()).toBe(false);
    process.env.SMTP_HOST = "smtp-relay.brevo.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USERNAME = "user@example.com";
    process.env.SMTP_PASSWORD = "secret";
    process.env.EMAIL_FROM = "HAMI <sender@example.com>";
    expect(isMailConfigured()).toBe(true);
    expect(smtpSettings()).toMatchObject({ host: "smtp-relay.brevo.com", port: 587 });
  });
});

describe("sending", () => {
  it("mailboxes the code and reports not_configured without a provider", async () => {
    delete process.env.EMAIL_PROVIDER;
    const result = await sendMail({ to: "a@example.com", subject: "Code", text: "123456", code: "123456" });
    expect(result).toEqual({ sent: false, reason: "not_configured" });
    expect(takeLastMailboxCode("a@example.com")).toBe("123456");
  });

  it("survives transport failure and still records the code", async () => {
    process.env.EMAIL_PROVIDER = "smtp";
    process.env.SMTP_HOST = "invalid.invalid";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USERNAME = "user";
    process.env.SMTP_PASSWORD = "secret";
    process.env.EMAIL_FROM = "HAMI <sender@example.com>";
    const result = await sendMail({ to: "b@example.com", subject: "Code", text: "654321", code: "654321" });
    expect(result).toEqual({ sent: false, reason: "send_failed" });
    expect(takeLastMailboxCode("b@example.com")).toBe("654321");
  }, 30_000);
});

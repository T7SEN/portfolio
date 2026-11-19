import "server-only";

import { Resend } from "resend";

import { ROLE_LABELS, type ContactPayload } from "./contact-shape";

// The one mail the site sends (REQ-FORM-03): the visitor's message, to the
// site's own address. Never a mail to the visitor, which would make the form
// a relay. Plain text only, and nothing the visitor typed reaches a header
// but their address in Reply-To.

export const MAIL_TIMEOUT_MS = 10000;
export const MAIL_FROM_NAME = "t7sen.com";
export const MAIL_SUBJECT = "Portfolio message";

export type MailFailure =
  "quota-day" | "quota-month" | "rate-limited" | "send-failed" | "send-unknown";

export type MailResult = { ok: true } | { ok: false; code: MailFailure };

/** The part of Resend's client this module calls; tests pass their own. */
export type MailClient = { emails: Pick<Resend["emails"], "send"> };

export function createMailClient(apiKey: string): MailClient {
  return new Resend(apiKey);
}

export type MailRequest = {
  message: Pick<ContactPayload, "id" | "role" | "name" | "email" | "message">;
  fromEmail: string;
  toEmail: string;
  client: MailClient;
  timeoutMs?: number;
};

const FAILURES = new Map<string, MailFailure>([
  ["daily_quota_exceeded", "quota-day"],
  ["monthly_quota_exceeded", "quota-month"],
  ["rate_limit_exceeded", "rate-limited"],
  // resend 6.37.0 names a request that broke on its way, or a body it could
  // not read, application_error (fetchRequest, dist/index.mjs lines 1709 to
  // 1788); Resend's own fault is internal_server_error; another request with
  // the same key still running is concurrent_idempotent_requests. In each
  // the mail may have left.
  ["application_error", "send-unknown"],
  ["internal_server_error", "send-unknown"],
  ["concurrent_idempotent_requests", "send-unknown"],
]);

export function mailSubject(role: ContactPayload["role"]): string {
  return `${MAIL_SUBJECT}: ${ROLE_LABELS[role]}`;
}

export function mailText(message: MailRequest["message"]): string {
  return [
    `Role: ${ROLE_LABELS[message.role]}`,
    `Name: ${message.name}`,
    `Email: ${message.email}`,
    "",
    message.message,
    "",
  ].join("\n");
}

export async function sendContactMail({
  message,
  fromEmail,
  toEmail,
  client,
  timeoutMs = MAIL_TIMEOUT_MS,
}: MailRequest): Promise<MailResult> {
  // The limit aborts the request and, should the client not heed the signal,
  // still ends the wait.
  const limit = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timed-out">((resolve) => {
    timer = setTimeout(() => {
      limit.abort();
      resolve("timed-out");
    }, timeoutMs);
  });
  try {
    const sent = await Promise.race([
      client.emails.send(
        {
          from: `${MAIL_FROM_NAME} <${fromEmail}>`,
          to: toEmail,
          replyTo: message.email,
          subject: mailSubject(message.role),
          text: mailText(message),
        },
        { idempotencyKey: message.id, signal: limit.signal },
      ),
      timedOut,
    ]);
    // Past the limit, with no answer at all, or with a throw, Resend may
    // still have taken the mail: unknown, never "not sent". Every error it
    // names otherwise is a refusal, so nothing left.
    if (sent === "timed-out") return { ok: false, code: "send-unknown" };
    if (sent.error) {
      return {
        ok: false,
        code: FAILURES.get(sent.error.name) ?? "send-failed",
      };
    }
    if (!sent.data) return { ok: false, code: "send-unknown" };
    return { ok: true };
  } catch {
    return { ok: false, code: "send-unknown" };
  } finally {
    clearTimeout(timer);
  }
}

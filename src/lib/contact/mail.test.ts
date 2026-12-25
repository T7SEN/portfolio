// @vitest-environment node
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  MAIL_TIMEOUT_MS,
  mailSubject,
  sendContactMail,
  type MailClient,
} from "./mail";

const ID = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
const MESSAGE = {
  id: ID,
  role: "client" as const,
  name: "Ada Example",
  email: "ada@example.com",
  message: "Hello.\nA second line.",
};
const ADDRESSES = { fromEmail: "from@example.com", toEmail: "to@example.com" };

type Send = MailClient["emails"]["send"];
type Sent = Awaited<ReturnType<Send>>;

const OK: Sent = { data: { id: "mail-1" }, error: null, headers: null };

function failing(name: string, statusCode: number | null = 429): Sent {
  return {
    data: null,
    error: { name, statusCode, message: "refused" },
    headers: null,
  } as Sent;
}

function clientOf(send: (...args: Parameters<Send>) => Promise<Sent>) {
  const spy = vi.fn(send);
  const client: MailClient = { emails: { send: spy as unknown as Send } };
  return { client, spy };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("sendContactMail", () => {
  test("REQ-FORM-03 sends one plain text mail, never html", async () => {
    const { client, spy } = clientOf(async () => OK);
    expect(
      await sendContactMail({ message: MESSAGE, ...ADDRESSES, client }),
    ).toEqual({ ok: true });
    expect(spy).toHaveBeenCalledTimes(1);
    const [payload] = spy.mock.calls[0] ?? [];
    expect(Object.keys(payload ?? {}).sort()).toEqual([
      "from",
      "replyTo",
      "subject",
      "text",
      "to",
    ]);
    expect(payload).not.toHaveProperty("html");
    expect(payload).not.toHaveProperty("react");
    expect(payload).not.toHaveProperty("headers");
    expect(payload?.text).toBe(
      "Role: Client\nName: Ada Example\nEmail: ada@example.com\n\nHello.\nA second line.\n",
    );
  });

  test("REQ-FORM-06 the subject is fixed words and the role's label", async () => {
    expect(mailSubject("recruiter")).toBe("Portfolio message: Recruiter");
    expect(mailSubject("client")).toBe("Portfolio message: Client");
    expect(mailSubject("other")).toBe("Portfolio message: Something else");
    const { client, spy } = clientOf(async () => OK);
    await sendContactMail({
      message: { ...MESSAGE, name: "SUBJECT-MARK", message: "BODY-MARK" },
      ...ADDRESSES,
      client,
    });
    const [payload] = spy.mock.calls[0] ?? [];
    expect(payload?.subject).toBe("Portfolio message: Client");
  });

  test("REQ-FORM-01 From is the site's name and address, To the site's address", async () => {
    const { client, spy } = clientOf(async () => OK);
    await sendContactMail({ message: MESSAGE, ...ADDRESSES, client });
    const [payload] = spy.mock.calls[0] ?? [];
    expect(payload?.from).toBe("t7sen.com <from@example.com>");
    expect(payload?.to).toBe("to@example.com");
  });

  test("REQ-FORM-06 reply-to is the visitor, and no mail goes to the visitor", async () => {
    const { client, spy } = clientOf(async () => OK);
    await sendContactMail({ message: MESSAGE, ...ADDRESSES, client });
    const [payload] = spy.mock.calls[0] ?? [];
    expect(payload?.replyTo).toBe("ada@example.com");
    expect(payload?.to).not.toContain("ada@example.com");
    expect(payload).not.toHaveProperty("cc");
    expect(payload).not.toHaveProperty("bcc");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test("REQ-FORM-06 the submission's id is the idempotency key", async () => {
    const { client, spy } = clientOf(async () => OK);
    await sendContactMail({ message: MESSAGE, ...ADDRESSES, client });
    const [, options] = spy.mock.calls[0] ?? [];
    expect(options?.idempotencyKey).toBe(ID);
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  test("REQ-FORM-03 each Resend limit has its own code", async () => {
    const cases = [
      ["daily_quota_exceeded", "quota-day"],
      ["monthly_quota_exceeded", "quota-month"],
      ["rate_limit_exceeded", "rate-limited"],
    ] as const;
    for (const [name, code] of cases) {
      const { client } = clientOf(async () => failing(name));
      expect(
        await sendContactMail({ message: MESSAGE, ...ADDRESSES, client }),
      ).toEqual({ ok: false, code });
    }
  });

  test("REQ-FORM-04 a Resend refusal is send-failed: nothing left", async () => {
    for (const name of [
      "validation_error",
      "invalid_from_address",
      "missing_api_key",
      "invalid_api_key",
      "restricted_api_key",
      "invalid_idempotent_request",
      "a_name_added_later",
      "constructor",
    ]) {
      const { client } = clientOf(async () => failing(name, 422));
      expect(
        await sendContactMail({ message: MESSAGE, ...ADDRESSES, client }),
      ).toEqual({ ok: false, code: "send-failed" });
    }
  });

  test("REQ-FORM-04 D-186 a request that broke on its way, Resend's own fault and a send with the same key still running are send-unknown: the mail may have left", async () => {
    for (const name of [
      "application_error",
      "internal_server_error",
      "concurrent_idempotent_requests",
    ]) {
      const { client } = clientOf(async () => failing(name, 500));
      expect(
        await sendContactMail({ message: MESSAGE, ...ADDRESSES, client }),
        name,
      ).toEqual({ ok: false, code: "send-unknown" });
    }
  });

  test("REQ-FORM-04 D-186 a thrown error and an empty answer are send-unknown", async () => {
    const thrown = clientOf(async () => {
      throw new TypeError("fetch failed");
    });
    expect(
      await sendContactMail({
        message: MESSAGE,
        ...ADDRESSES,
        client: thrown.client,
      }),
    ).toEqual({ ok: false, code: "send-unknown" });
    const empty = clientOf(
      async () =>
        ({ data: null, error: null, headers: null }) as unknown as Sent,
    );
    expect(
      await sendContactMail({
        message: MESSAGE,
        ...ADDRESSES,
        client: empty.client,
      }),
    ).toEqual({ ok: false, code: "send-unknown" });
  });

  test("REQ-FORM-04 D-186 a send past the time limit is aborted and send-unknown, never not sent", async () => {
    vi.useFakeTimers();
    expect(MAIL_TIMEOUT_MS).toBe(10000);
    let signal: AbortSignal | undefined;
    const { client } = clientOf((_payload, options) => {
      signal = options?.signal;
      return new Promise<Sent>(() => undefined);
    });
    const pending = sendContactMail({ message: MESSAGE, ...ADDRESSES, client });
    await vi.advanceTimersByTimeAsync(MAIL_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false, code: "send-unknown" });
    expect(signal?.aborted).toBe(true);
  });

  test("REQ-FORM-03 the time limit's timer is cleared after an answer", async () => {
    vi.useFakeTimers();
    const { client } = clientOf(async () => OK);
    await sendContactMail({ message: MESSAGE, ...ADDRESSES, client });
    expect(vi.getTimerCount()).toBe(0);
  });

  test("REQ-FORM-01 the module is marked server only", () => {
    const source = readFileSync(new URL("./mail.ts", import.meta.url), "utf8");
    expect(source.startsWith('import "server-only";')).toBe(true);
  });
});

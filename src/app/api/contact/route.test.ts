// @vitest-environment node
import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  CONTACT_LIMITS,
  CONTACT_STATUS,
  readAnswer,
  type ContactPayload,
} from "@/lib/contact/contact-shape";

vi.mock("server-only", () => ({}));

// Resend's client is replaced whole: no test sends mail.
const resend = vi.hoisted(() => ({
  keys: [] as unknown[],
  send: vi.fn(),
}));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: resend.send };
    constructor(key: unknown) {
      resend.keys.push(key);
    }
  },
}));

import { checkKey } from "@/lib/contact/turnstile";

import * as route from "./route";

const ID = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
const URL_ = "https://t7sen.com/api/contact";

// Distinct words, so a leak into a log or an answer is found by a search.
const PAYLOAD: ContactPayload = {
  id: ID,
  role: "recruiter",
  name: "Nameword Example",
  email: "mailword@example.com",
  message: "Bodyword line one.\nBodyword line two.",
  token: "TOKENWORD.DUMMY.TOKEN",
};

// Stand-in values: none is a real key.
const ENV = {
  RESEND_API_KEY: "resend-stand-in",
  TURNSTILE_SECRET_KEY: "secret-stand-in",
  CONTACT_TO_EMAIL: "to@example.com",
  CONTACT_FROM_EMAIL: "from@example.com",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-stand-in",
};

const siteverify = vi.fn<typeof fetch>();
const lines: string[] = [];

function post(
  body: BodyInit | null = JSON.stringify(PAYLOAD),
  headers: Record<string, string> = { "content-type": "application/json" },
) {
  return route.POST(new Request(URL_, { method: "POST", headers, body }));
}

function check(body: unknown, status = 200) {
  siteverify.mockImplementation(async () => Response.json(body, { status }));
}

async function expectAnswer(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toContain("application/json");
  const json = (await response.json()) as unknown;
  expect(json).toEqual(body);
  // The form's reader takes every answer the handler gives.
  expect(readAnswer(json)).toEqual(body);
}

beforeEach(() => {
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubGlobal("fetch", siteverify);
  check({ success: true, hostname: "localhost" });
  resend.send.mockImplementation(async () => ({
    data: { id: "mail-1" },
    error: null,
    headers: null,
  }));
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  siteverify.mockReset();
  resend.send.mockReset();
  resend.keys.length = 0;
  lines.length = 0;
});

describe("POST /api/contact", () => {
  test("REQ-FORM-01 exports POST and the Node runtime, nothing else", () => {
    expect(Object.keys(route).sort()).toEqual(["POST", "runtime"]);
    expect(route.runtime).toBe("nodejs");
  });

  test("REQ-FORM-01 REQ-FORM-02 REQ-FORM-03 a checked message is sent once", async () => {
    await expectAnswer(await post(), 200, { ok: true });

    expect(siteverify).toHaveBeenCalledTimes(1);
    const [url, init] = siteverify.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      secret: "secret-stand-in",
      response: PAYLOAD.token,
      // Turnstile's key is this token's in this submission; Resend's below
      // is the submission's id itself.
      idempotency_key: checkKey(ID, PAYLOAD.token),
    });

    expect(resend.keys).toEqual(["resend-stand-in"]);
    expect(resend.send).toHaveBeenCalledTimes(1);
    const [mail, options] = resend.send.mock.calls[0] ?? [];
    expect(mail).toEqual({
      from: "t7sen.com <from@example.com>",
      to: "to@example.com",
      replyTo: PAYLOAD.email,
      subject: "Portfolio message: Recruiter",
      text: `Role: Recruiter\nName: ${PAYLOAD.name}\nEmail: ${PAYLOAD.email}\n\n${PAYLOAD.message}\n`,
    });
    expect((options as { idempotencyKey: string }).idempotencyKey).toBe(ID);
  });

  test("REQ-FORM-06 415 for anything but application/json, before the body is read", async () => {
    const types = [
      "text/plain",
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "application/jsonp",
      "text/json",
    ];
    for (const type of types) {
      const response = await post(JSON.stringify(PAYLOAD), {
        "content-type": type,
      });
      await expectAnswer(response, 415, { ok: false, code: "wrong-type" });
    }
    const bare = new Request(URL_, { method: "POST" });
    await expectAnswer(await route.POST(bare), 415, {
      ok: false,
      code: "wrong-type",
    });
    expect(siteverify).not.toHaveBeenCalled();
    expect(resend.send).not.toHaveBeenCalled();

    const withCharset = await post(JSON.stringify(PAYLOAD), {
      "content-type": "Application/JSON; charset=utf-8",
    });
    expect(withCharset.status).toBe(200);
  });

  test("REQ-FORM-06 413 for a body over the cap, with no check and no send", async () => {
    const big = JSON.stringify({
      ...PAYLOAD,
      message: "m".repeat(CONTACT_LIMITS.bodyBytes),
    });
    await expectAnswer(await post(big), 413, { ok: false, code: "too-large" });

    // The same with a Content-Length that claims a small body.
    const lying = await post(big, {
      "content-type": "application/json",
      "content-length": "20",
    });
    await expectAnswer(lying, 413, { ok: false, code: "too-large" });

    // And with a stream that has no length at all.
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(4096).fill(0x20));
      },
    });
    const streamed = new Request(URL_, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expectAnswer(await route.POST(streamed), 413, {
      ok: false,
      code: "too-large",
    });

    expect(siteverify).not.toHaveBeenCalled();
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-06 400 for a body that is empty, not UTF-8 or not JSON", async () => {
    for (const body of ["", "name=x&message=y", new Uint8Array([0x7b, 0xff])]) {
      await expectAnswer(await post(body), 400, {
        ok: false,
        code: "invalid",
        fields: {},
      });
    }
    expect(siteverify).not.toHaveBeenCalled();
  });

  test("REQ-FORM-06 400 with field codes, nothing echoed, no check and no send", async () => {
    const response = await post(
      JSON.stringify({
        ...PAYLOAD,
        name: "Nameword\r\nBcc: other@example.com",
        email: "mailword@example.com, other@example.com",
        role: "admin",
        message: "",
      }),
    );
    const text = await response.clone().text();
    await expectAnswer(response, 400, {
      ok: false,
      code: "invalid",
      fields: {
        name: "invalid",
        email: "invalid",
        role: "invalid",
        message: "required",
      },
    });
    for (const word of ["Nameword", "mailword", "admin", "other@"]) {
      expect(text).not.toContain(word);
    }

    const unknown = await post(JSON.stringify({ ...PAYLOAD, extra: "x" }));
    await expectAnswer(unknown, 400, {
      ok: false,
      code: "invalid",
      fields: {},
    });
    expect(siteverify).not.toHaveBeenCalled();
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-04 fails closed with not-configured", async () => {
    for (const name of Object.keys(ENV)) {
      vi.stubEnv(name, "");
      await expectAnswer(await post(), 503, {
        ok: false,
        code: "not-configured",
      });
      expect(lines.at(-1)).toBe(`contact 503 not-configured missing ${name}`);
      vi.stubEnv(name, ENV[name as keyof typeof ENV]);
    }
    for (const name of Object.keys(ENV)) vi.stubEnv(name, "");
    await expectAnswer(await post(), 503, {
      ok: false,
      code: "not-configured",
    });
    // Nothing is checked and nothing is sent without the environment.
    expect(siteverify).not.toHaveBeenCalled();
    expect(resend.send).not.toHaveBeenCalled();
    expect(resend.keys).toEqual([]);
  });

  test("REQ-FORM-04 there is no switch that skips the check or the send", async () => {
    // Every name a test switch might use, set at once, changes nothing.
    for (const name of [
      "NODE_ENV",
      "CI",
      "E2E",
      "PLAYWRIGHT",
      "TEST",
      "CONTACT_TEST",
      "SKIP_TURNSTILE",
      "TURNSTILE_BYPASS",
      "MOCK_MAIL",
    ]) {
      vi.stubEnv(name, name === "NODE_ENV" ? "test" : "1");
    }
    check({ success: false, "error-codes": ["invalid-input-response"] });
    const response = await route.POST(
      new Request(`${URL_}?test=1&skip=1`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-test": "1",
          "x-skip-turnstile": "1",
        },
        body: JSON.stringify(PAYLOAD),
      }),
    );
    await expectAnswer(response, 403, { ok: false, code: "check-failed" });
    expect(resend.send).not.toHaveBeenCalled();

    const source = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
    expect(source).not.toContain("process.env");
    expect(source).not.toContain("NODE_ENV");
    expect(source).not.toContain("searchParams");
  });

  test("REQ-SEC-03 refuses published test keys in Production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    check({ success: true, hostname: "t7sen.com" });
    expect((await post()).status).toBe(200);

    vi.stubEnv("TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA");
    await expectAnswer(await post(), 503, {
      ok: false,
      code: "not-configured",
    });
    expect(lines.at(-1)).toBe(
      "contact 503 not-configured test-keys TURNSTILE_SECRET_KEY",
    );
    expect(siteverify).toHaveBeenCalledTimes(1);
    expect(resend.send).toHaveBeenCalledTimes(1);

    // The same key outside Production runs.
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await post()).status).toBe(200);
  });

  test("REQ-FORM-02 403 check-failed for a refused token, and nothing is sent", async () => {
    check({ success: false, "error-codes": ["invalid-input-response"] });
    await expectAnswer(await post(), 403, { ok: false, code: "check-failed" });
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-04 403 check-expired for a spent or timed-out token", async () => {
    check({ success: false, "error-codes": ["timeout-or-duplicate"] });
    await expectAnswer(await post(), 403, { ok: false, code: "check-expired" });
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-04 503 check-unavailable for a network error, a 5xx and a body that is not JSON", async () => {
    siteverify.mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    await expectAnswer(await post(), 503, {
      ok: false,
      code: "check-unavailable",
    });
    siteverify.mockImplementation(
      async () => new Response("Bad gateway", { status: 502 }),
    );
    await expectAnswer(await post(), 503, {
      ok: false,
      code: "check-unavailable",
    });
    siteverify.mockImplementation(async () => new Response("<html></html>"));
    await expectAnswer(await post(), 503, {
      ok: false,
      code: "check-unavailable",
    });
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-04 503 not-configured when Cloudflare refuses the secret", async () => {
    check({ success: false, "error-codes": ["invalid-input-secret"] });
    await expectAnswer(await post(), 503, {
      ok: false,
      code: "not-configured",
    });
    expect(lines.at(-1)).toBe(
      "contact 503 not-configured refused TURNSTILE_SECRET_KEY",
    );
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-02 in Production a token solved on another host is refused", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    check({ success: true, hostname: "example.com" });
    await expectAnswer(await post(), 403, { ok: false, code: "check-failed" });
    expect(resend.send).not.toHaveBeenCalled();
  });

  test("REQ-FORM-03 REQ-FORM-06 the quota codes: 503 quota-day, 503 quota-month, 429 rate-limited", async () => {
    const cases = [
      ["daily_quota_exceeded", 503, "quota-day"],
      ["monthly_quota_exceeded", 503, "quota-month"],
      ["rate_limit_exceeded", 429, "rate-limited"],
    ] as const;
    for (const [name, status, code] of cases) {
      resend.send.mockImplementation(async () => ({
        data: null,
        error: { name, statusCode: 429, message: "refused" },
        headers: null,
      }));
      await expectAnswer(await post(), status, { ok: false, code });
    }
  });

  test("REQ-FORM-04 502 send-failed for a Resend refusal; 504 send-unknown where the mail may have left: a thrown error or a request that broke on its way (D-186)", async () => {
    resend.send.mockImplementation(async () => ({
      data: null,
      error: { name: "validation_error", statusCode: 422, message: "refused" },
      headers: null,
    }));
    await expectAnswer(await post(), 502, { ok: false, code: "send-failed" });
    resend.send.mockImplementation(async () => ({
      data: null,
      error: {
        name: "application_error",
        statusCode: null,
        message: "Unable to fetch data.",
      },
      headers: null,
    }));
    await expectAnswer(await post(), 504, { ok: false, code: "send-unknown" });
    resend.send.mockImplementation(async () => {
      throw new Error(`could not send to ${PAYLOAD.email}`);
    });
    await expectAnswer(await post(), 504, { ok: false, code: "send-unknown" });
  });

  test("REQ-FORM-04 every code answers with its own status", () => {
    expect(CONTACT_STATUS).toMatchObject({
      "wrong-type": 415,
      "too-large": 413,
      invalid: 400,
      "check-failed": 403,
      "check-expired": 403,
      "check-unavailable": 503,
      "not-configured": 503,
      "rate-limited": 429,
      "quota-day": 503,
      "quota-month": 503,
      "send-failed": 502,
      "send-unknown": 504,
    });
  });

  test("REQ-FORM-06 the log holds no field of the payload", async () => {
    // One request down every path, each carrying the payload's words.
    await post();
    await post(JSON.stringify({ ...PAYLOAD, name: "Nameword\nBcc: x" }));
    await post(JSON.stringify({ ...PAYLOAD, Nameword: "Bodyword" }));
    await post(`{"name":"Nameword","message":"Bodyword"`);
    await post(JSON.stringify(PAYLOAD), { "content-type": "text/plain" });
    await post(
      JSON.stringify({ ...PAYLOAD, message: "Bodyword".repeat(4000) }),
    );
    check({ success: false, "error-codes": ["invalid-input-response"] });
    await post();
    check({ success: false, "error-codes": ["timeout-or-duplicate"] });
    await post();
    siteverify.mockImplementation(async () => {
      throw new Error(`Nameword ${PAYLOAD.token}`);
    });
    await post();
    check({ success: true });
    resend.send.mockImplementation(async () => ({
      data: null,
      error: {
        name: "validation_error",
        statusCode: 422,
        message: `Bodyword ${PAYLOAD.email}`,
      },
      headers: null,
    }));
    await post();
    resend.send.mockImplementation(async () => {
      throw new Error(`Bodyword ${PAYLOAD.email}`);
    });
    await post();
    vi.stubEnv("RESEND_API_KEY", "");
    await post();

    expect(lines).toEqual([
      "contact 200 ok",
      "contact 400 invalid name",
      "contact 400 invalid shape",
      "contact 400 invalid not-json",
      "contact 415 wrong-type",
      "contact 413 too-large",
      "contact 403 check-failed",
      "contact 403 check-expired",
      "contact 503 check-unavailable",
      "contact 502 send-failed",
      "contact 504 send-unknown",
      "contact 503 not-configured missing RESEND_API_KEY",
    ]);
    const all = lines.join("\n");
    const secrets = [
      ...Object.values(ENV),
      PAYLOAD.id,
      PAYLOAD.token,
      "Nameword",
      "mailword",
      "Bodyword",
      "example.com",
    ];
    for (const word of secrets) expect(all).not.toContain(word);
    // One line a request, each a plain string.
    for (const call of [
      ...vi.mocked(console.info).mock.calls,
      ...vi.mocked(console.warn).mock.calls,
    ]) {
      expect(call).toHaveLength(1);
      expect(typeof call[0]).toBe("string");
    }
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
    expect(vi.mocked(console.log)).not.toHaveBeenCalled();
  });

  test("REQ-FORM-04 an unexpected throw answers send-failed, never ok", async () => {
    const broken = {
      headers: new Headers({ "content-type": "application/json" }),
      get body(): ReadableStream<Uint8Array> {
        throw new Error("Bodyword");
      },
    } as unknown as Request;
    await expectAnswer(await route.POST(broken), 502, {
      ok: false,
      code: "send-failed",
    });
    expect(lines).toEqual(["contact 502 send-failed unexpected"]);
  });
});

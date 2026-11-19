// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  checkKey,
  PRODUCTION_HOSTNAMES,
  SITEVERIFY_TIMEOUT_MS,
  SITEVERIFY_URL,
  verifyTurnstile,
} from "./turnstile";

const ID = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
const BASE = { token: "a-token", id: ID, secret: "a-secret" };

type Call = { url: string; init: RequestInit };

// A siteverify that answers with the given body and status and records what
// it was asked.
function answering(body: unknown, status = 200) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return typeof body === "string"
      ? new Response(body, { status })
      : Response.json(body, { status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

function check(body: unknown, { status = 200, isProduction = false } = {}) {
  return verifyTurnstile({
    ...BASE,
    isProduction,
    fetch: answering(body, status).fetch,
  });
}

describe("verifyTurnstile", () => {
  test("REQ-FORM-02 posts the secret and the token to siteverify as JSON", async () => {
    const { fetch, calls } = answering({ success: true });
    expect(await verifyTurnstile({ ...BASE, isProduction: false, fetch })).toBe(
      "passed",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(SITEVERIFY_URL).toBe(calls[0]?.url);
    expect(calls[0]?.init.method).toBe("POST");
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      secret: "a-secret",
      response: "a-token",
      idempotency_key: checkKey(ID, "a-token"),
    });
  });

  test("REQ-FORM-02 M7 one idempotency key for each token of a submission: the same pair the same key, a new token or a new submission its own", async () => {
    const { fetch, calls } = answering({ success: true });
    await verifyTurnstile({ ...BASE, isProduction: false, fetch });
    await verifyTurnstile({ ...BASE, isProduction: false, fetch });
    // The same message sent again keeps its id but carries a new token.
    await verifyTurnstile({
      ...BASE,
      token: "another-token",
      isProduction: false,
      fetch,
    });
    const other = "9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
    await verifyTurnstile({ ...BASE, id: other, isProduction: false, fetch });
    const keys = calls.map(
      (call) =>
        (JSON.parse(String(call.init.body)) as { idempotency_key: string })
          .idempotency_key,
    );
    // Worked out apart from this code, with Python's uuid.uuid5(namespace,
    // token): the version 5 UUID of the token in the submission's id.
    expect(keys).toEqual([
      "1b2c873a-68be-5b9f-926e-463b4b44404f",
      "1b2c873a-68be-5b9f-926e-463b4b44404f",
      "f3963a92-d996-57ad-a60e-c7e11fd59ab1",
      "ea0d13fb-9137-5ad4-92dd-b859f929246f",
    ]);
  });

  test("REQ-FORM-02 the key is a version 5 UUID, as the example in Python's uuid docs gives it", () => {
    // uuid.uuid5(uuid.NAMESPACE_DNS, "python.org") in Python's docs.
    expect(checkKey("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "python.org")).toBe(
      "886313e1-3b8a-5372-9b90-0c9aee199e5d",
    );
  });

  test("REQ-FORM-02 a refused token is failed", async () => {
    expect(
      await check({
        success: false,
        "error-codes": ["invalid-input-response"],
      }),
    ).toBe("failed");
    expect(await check({ success: false })).toBe("failed");
  });

  test("REQ-FORM-04 a spent or timed-out token is expired, not failed", async () => {
    expect(
      await check({ success: false, "error-codes": ["timeout-or-duplicate"] }),
    ).toBe("expired");
  });

  test("REQ-FORM-04 a time limit is unavailable", async () => {
    expect(SITEVERIFY_TIMEOUT_MS).toBe(10000);
    let signal: AbortSignal | null | undefined;
    // Answers only when its signal aborts, as a stalled connection would.
    const stalled = ((_url: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason);
        });
      });
    }) as typeof globalThis.fetch;
    const outcome = await verifyTurnstile({
      ...BASE,
      isProduction: false,
      fetch: stalled,
      timeoutMs: 20,
    });
    expect(outcome).toBe("unavailable");
    expect(signal?.aborted).toBe(true);
    expect((signal?.reason as DOMException).name).toBe("TimeoutError");
  });

  test("REQ-FORM-04 a network error is unavailable", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof globalThis.fetch;
    expect(
      await verifyTurnstile({ ...BASE, isProduction: false, fetch: down }),
    ).toBe("unavailable");
  });

  test("REQ-FORM-04 a 5xx is unavailable, whatever its body says", async () => {
    expect(await check("Bad gateway", { status: 502 })).toBe("unavailable");
    expect(await check({ success: true }, { status: 500 })).toBe("unavailable");
    expect(await check({ success: false }, { status: 503 })).toBe(
      "unavailable",
    );
    expect(await check({ success: true }, { status: 302 })).toBe("unavailable");
  });

  test("REQ-FORM-04 a body that is not JSON, or not an answer, is unavailable", async () => {
    expect(await check("<html>busy</html>")).toBe("unavailable");
    expect(await check("")).toBe("unavailable");
    expect(await check([])).toBe("unavailable");
    expect(await check("null")).toBe("unavailable");
    expect(await check({})).toBe("unavailable");
    expect(await check({ success: "true" })).toBe("unavailable");
    expect(
      await check({ success: false, "error-codes": ["internal-error"] }),
    ).toBe("unavailable");
  });

  test("REQ-FORM-04 a refused secret is misconfigured", async () => {
    expect(
      await check({ success: false, "error-codes": ["invalid-input-secret"] }),
    ).toBe("misconfigured");
    expect(
      await check({ success: false, "error-codes": ["missing-input-secret"] }),
    ).toBe("misconfigured");
    expect(
      await check(
        { success: false, "error-codes": ["invalid-input-secret"] },
        { status: 400 },
      ),
    ).toBe("misconfigured");
  });

  test("REQ-FORM-02 in Production the hostname must be the site's", async () => {
    expect(PRODUCTION_HOSTNAMES).toEqual(["t7sen.com", "www.t7sen.com"]);
    for (const hostname of PRODUCTION_HOSTNAMES) {
      expect(
        await check({ success: true, hostname }, { isProduction: true }),
      ).toBe("passed");
    }
    for (const hostname of [
      "example.com",
      "t7sen.com.example.com",
      "links.t7sen.com",
      "localhost",
      "",
      undefined,
      7,
    ]) {
      expect(
        await check({ success: true, hostname }, { isProduction: true }),
      ).toBe("failed");
    }
    // Outside Production the test keys answer with another hostname.
    expect(await check({ success: true, hostname: "example.com" })).toBe(
      "passed",
    );
    expect(await check({ success: true })).toBe("passed");
  });

  test("REQ-FORM-01 the module is marked server only", () => {
    const source = readFileSync(
      new URL("./turnstile.ts", import.meta.url),
      "utf8",
    );
    expect(source.startsWith('import "server-only";')).toBe(true);
  });
});

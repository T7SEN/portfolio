import "server-only";

import { createHash } from "node:crypto";

// Turnstile's server-side check (REQ-FORM-02). A check that could not run is
// never read as a visitor who failed it: each outcome is its own value, and
// every one but "passed" stops the send.

export const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const SITEVERIFY_TIMEOUT_MS = 10000;

/** The hostnames a token may have been solved on in Production. */
export const PRODUCTION_HOSTNAMES: readonly string[] = [
  "t7sen.com",
  "www.t7sen.com",
];

/**
 * passed: Cloudflare accepted the token. failed: it refused it. expired: the
 * token timed out or was already spent. unavailable: no usable answer came
 * (time limit, network, a status that is not 2xx, a body that is not JSON, or
 * Cloudflare's own internal error). misconfigured: Cloudflare refused the
 * secret.
 */
export type TurnstileOutcome =
  "passed" | "failed" | "expired" | "unavailable" | "misconfigured";

export type TurnstileRequest = {
  token: string;
  /** The submission's id; with the token, it names the idempotency key. */
  id: string;
  secret: string;
  isProduction: boolean;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

const SECRET_ERRORS = ["invalid-input-secret", "missing-input-secret"];

/**
 * The idempotency key for one token of one submission: the name-based UUID
 * (version 5, RFC 9562) of the token in the submission's id. Cloudflare's key
 * lets a retried call check the same token without spending it twice. A
 * second press of the same message keeps its id but carries a new token,
 * since a token is single use, and what Cloudflare does with a known key and
 * a new token is not documented, so each token gets its own key: the same
 * pair always gives the same key, and a new token a new one.
 */
export function checkKey(id: string, token: string): string {
  const namespace = Buffer.from(id.replaceAll("-", ""), "hex");
  const hash = createHash("sha1")
    .update(namespace)
    .update(token, "utf8")
    .digest()
    .subarray(0, 16);
  hash.writeUInt8((hash.readUInt8(6) & 0x0f) | 0x50, 6);
  hash.writeUInt8((hash.readUInt8(8) & 0x3f) | 0x80, 8);
  const hex = hash.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function errorCodes(body: Record<string, unknown>): string[] {
  const codes = body["error-codes"];
  return Array.isArray(codes)
    ? codes.filter((code): code is string => typeof code === "string")
    : [];
}

export async function verifyTurnstile({
  token,
  id,
  secret,
  isProduction,
  fetch: send = fetch,
  timeoutMs = SITEVERIFY_TIMEOUT_MS,
}: TurnstileRequest): Promise<TurnstileOutcome> {
  let status: boolean;
  let body: unknown;
  try {
    const response = await send(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret,
        response: token,
        idempotency_key: checkKey(id, token),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.ok;
    body = await response.json();
  } catch {
    // The time limit, a network failure or a body that is not JSON.
    return "unavailable";
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "unavailable";
  }
  const answer = body as Record<string, unknown>;
  const codes = errorCodes(answer);

  if (codes.some((code) => SECRET_ERRORS.includes(code))) {
    return "misconfigured";
  }
  if (!status || typeof answer.success !== "boolean") return "unavailable";

  if (answer.success) {
    if (isProduction) {
      const hostname = answer.hostname;
      if (
        typeof hostname !== "string" ||
        !PRODUCTION_HOSTNAMES.includes(hostname)
      ) {
        return "failed";
      }
    }
    return "passed";
  }
  if (codes.includes("timeout-or-duplicate")) return "expired";
  if (codes.includes("internal-error")) return "unavailable";
  return "failed";
}

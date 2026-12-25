import "server-only";

import { isEmailAddress } from "@/lib/contact/contact-shape";

// The one place the server reads its environment (REQ-SEC-01). Values are read
// when a function is called, never when the module loads, and a failure names
// the variables only, never a value.

/**
 * Cloudflare's published Turnstile test keys. They are public values, not
 * secrets: the always-pass secret accepts any token, so none of them may run
 * in Production (REQ-SEC-03). One list, which the env check script mirrors.
 */
export const TURNSTILE_TEST_KEYS = {
  siteKeys: [
    "1x00000000000000000000AA",
    "2x00000000000000000000AB",
    "1x00000000000000000000BB",
    "2x00000000000000000000BB",
    "3x00000000000000000000FF",
  ],
  secrets: [
    "1x0000000000000000000000000000000AA",
    "2x0000000000000000000000000000000AA",
    "3x0000000000000000000000000000000AA",
  ],
} as const;

export const CONTACT_ENV_NAMES = [
  "RESEND_API_KEY",
  "TURNSTILE_SECRET_KEY",
  "CONTACT_TO_EMAIL",
  "CONTACT_FROM_EMAIL",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
] as const;
export type ContactEnvName = (typeof CONTACT_ENV_NAMES)[number];

export type ContactEnv = {
  resendApiKey: string;
  turnstileSecret: string;
  toEmail: string;
  fromEmail: string;
  isProduction: boolean;
};

/**
 * missing: a name has no value. test-keys: a published Turnstile test key in
 * Production. malformed: an address that is not one plain address.
 */
export type EnvFailure = "missing" | "test-keys" | "malformed";

export type EnvResult =
  | { ok: true; value: ContactEnv }
  | { ok: false; code: EnvFailure; names: ContactEnvName[] };

type Env = Readonly<Record<string, string | undefined>>;

/**
 * True only on Vercel's Production environment. Vercel sets VERCEL_ENV to
 * production, preview or development at build time and at run time.
 */
export function isProduction(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production";
}

export function readContactEnv(env: Env = process.env): EnvResult {
  const read = (name: ContactEnvName): string => (env[name] ?? "").trim();

  const missing = CONTACT_ENV_NAMES.filter((name) => read(name) === "");
  if (missing.length > 0) return { ok: false, code: "missing", names: missing };

  const production = isProduction(env);
  if (production) {
    const siteKeys: readonly string[] = TURNSTILE_TEST_KEYS.siteKeys;
    const secrets: readonly string[] = TURNSTILE_TEST_KEYS.secrets;
    const testKeys: ContactEnvName[] = [];
    if (secrets.includes(read("TURNSTILE_SECRET_KEY"))) {
      testKeys.push("TURNSTILE_SECRET_KEY");
    }
    if (siteKeys.includes(read("NEXT_PUBLIC_TURNSTILE_SITE_KEY"))) {
      testKeys.push("NEXT_PUBLIC_TURNSTILE_SITE_KEY");
    }
    if (testKeys.length > 0) {
      return { ok: false, code: "test-keys", names: testKeys };
    }
  }

  // Both addresses reach mail headers, so each must be one plain address.
  const malformed = (
    ["CONTACT_TO_EMAIL", "CONTACT_FROM_EMAIL"] as const
  ).filter((name) => !isEmailAddress(read(name)));
  if (malformed.length > 0) {
    return { ok: false, code: "malformed", names: malformed };
  }

  return {
    ok: true,
    value: {
      resendApiKey: read("RESEND_API_KEY"),
      turnstileSecret: read("TURNSTILE_SECRET_KEY"),
      toEmail: read("CONTACT_TO_EMAIL"),
      fromEmail: read("CONTACT_FROM_EMAIL"),
      isProduction: production,
    },
  };
}

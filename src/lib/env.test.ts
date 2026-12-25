// @vitest-environment node
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, test, vi } from "vitest";

// The marker package throws outside a server build; the test stands in for one.
vi.mock("server-only", () => ({}));

import {
  CONTACT_ENV_NAMES,
  TURNSTILE_TEST_KEYS,
  isProduction,
  readContactEnv,
} from "./env";

// Stand-in values: none is a real key.
const SET = {
  RESEND_API_KEY: "resend-value",
  TURNSTILE_SECRET_KEY: "turnstile-secret-value",
  CONTACT_TO_EMAIL: "to@example.com",
  CONTACT_FROM_EMAIL: "from@example.com",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-key-value",
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isProduction", () => {
  test("REQ-SEC-03 only VERCEL_ENV production is Production", () => {
    expect(isProduction({ VERCEL_ENV: "production" })).toBe(true);
    expect(isProduction({ VERCEL_ENV: "preview" })).toBe(false);
    expect(isProduction({ VERCEL_ENV: "development" })).toBe(false);
    expect(isProduction({})).toBe(false);
    // A production build on a preview or on the PC is not Production.
    expect(isProduction({ NODE_ENV: "production" })).toBe(false);
    expect(
      isProduction({ NODE_ENV: "production", VERCEL_ENV: "preview" }),
    ).toBe(false);
  });
});

describe("readContactEnv", () => {
  test("REQ-SEC-01 returns the values when every name is set", () => {
    expect(readContactEnv(SET)).toEqual({
      ok: true,
      value: {
        resendApiKey: "resend-value",
        turnstileSecret: "turnstile-secret-value",
        toEmail: "to@example.com",
        fromEmail: "from@example.com",
        isProduction: false,
      },
    });
    const live = readContactEnv({ ...SET, VERCEL_ENV: "production" });
    expect(live.ok && live.value.isProduction).toBe(true);
  });

  test("REQ-SEC-01 reports missing names only, never a value", () => {
    expect(readContactEnv({})).toEqual({
      ok: false,
      code: "missing",
      names: [...CONTACT_ENV_NAMES],
    });
    const partial = readContactEnv({
      ...SET,
      RESEND_API_KEY: "",
      CONTACT_TO_EMAIL: "   ",
    });
    expect(partial).toEqual({
      ok: false,
      code: "missing",
      names: ["RESEND_API_KEY", "CONTACT_TO_EMAIL"],
    });
    for (const value of Object.values(SET)) {
      expect(JSON.stringify(partial)).not.toContain(value);
    }
  });

  test("REQ-SEC-01 reads the environment when called, not when loaded", () => {
    for (const name of CONTACT_ENV_NAMES) vi.stubEnv(name, "");
    vi.stubEnv("VERCEL_ENV", "");
    expect(readContactEnv().ok).toBe(false);
    for (const [name, value] of Object.entries(SET)) vi.stubEnv(name, value);
    expect(readContactEnv().ok).toBe(true);
    expect(isProduction()).toBe(false);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(isProduction()).toBe(true);
  });

  test("REQ-SEC-03 refuses published test keys in Production", () => {
    const production = { ...SET, VERCEL_ENV: "production" };
    for (const secret of TURNSTILE_TEST_KEYS.secrets) {
      expect(
        readContactEnv({ ...production, TURNSTILE_SECRET_KEY: secret }),
      ).toEqual({
        ok: false,
        code: "test-keys",
        names: ["TURNSTILE_SECRET_KEY"],
      });
    }
    for (const siteKey of TURNSTILE_TEST_KEYS.siteKeys) {
      expect(
        readContactEnv({
          ...production,
          NEXT_PUBLIC_TURNSTILE_SITE_KEY: siteKey,
        }),
      ).toEqual({
        ok: false,
        code: "test-keys",
        names: ["NEXT_PUBLIC_TURNSTILE_SITE_KEY"],
      });
    }
    expect(
      readContactEnv({
        ...production,
        TURNSTILE_SECRET_KEY: ` ${TURNSTILE_TEST_KEYS.secrets[0]} `,
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_TEST_KEYS.siteKeys[0],
      }),
    ).toEqual({
      ok: false,
      code: "test-keys",
      names: ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"],
    });
  });

  test("REQ-FORM-02 the test keys run in development and on a preview", () => {
    for (const VERCEL_ENV of [undefined, "development", "preview"]) {
      expect(
        readContactEnv({
          ...SET,
          VERCEL_ENV,
          TURNSTILE_SECRET_KEY: TURNSTILE_TEST_KEYS.secrets[0],
          NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_TEST_KEYS.siteKeys[0],
        }).ok,
      ).toBe(true);
    }
  });

  test.each(["1x00000000000000000000BB", "2x00000000000000000000BB"])(
    "REQ-SEC-03 the invisible test site key %s is refused in Production",
    (key) => {
      expect(
        readContactEnv({
          ...SET,
          VERCEL_ENV: "production",
          NEXT_PUBLIC_TURNSTILE_SITE_KEY: key,
        }),
      ).toEqual({
        ok: false,
        code: "test-keys",
        names: ["NEXT_PUBLIC_TURNSTILE_SITE_KEY"],
      });
    },
  );

  test("REQ-SEC-03 the list holds the keys Cloudflare publishes", () => {
    expect(TURNSTILE_TEST_KEYS).toEqual({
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
    });
  });

  test("REQ-FORM-06 refuses an address that is not one plain address", () => {
    expect(
      readContactEnv({
        ...SET,
        CONTACT_FROM_EMAIL: "Someone <from@example.com>",
      }),
    ).toEqual({ ok: false, code: "malformed", names: ["CONTACT_FROM_EMAIL"] });
    expect(
      readContactEnv({
        ...SET,
        CONTACT_TO_EMAIL: "to@example.com, other@example.com",
      }),
    ).toEqual({ ok: false, code: "malformed", names: ["CONTACT_TO_EMAIL"] });
  });

  test("REQ-FORM-01 the module is marked server only", () => {
    const source = readFileSync(new URL("./env.ts", import.meta.url), "utf8");
    expect(source.startsWith('import "server-only";')).toBe(true);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ANALYTICS_EU_HOST, readAnalyticsEnv } from "./public-env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public analytics env", () => {
  it("REQ-PRIV-05 gives no key where none is set, so analytics does nothing", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", undefined);
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", undefined);

    expect(readAnalyticsEnv()).toEqual({ key: null, host: ANALYTICS_EU_HOST });
  });

  it.each(["", "   "])("REQ-PRIV-05 a key of %j counts as no key", (value) => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", value);
    expect(readAnalyticsEnv().key).toBeNull();
  });

  it("REQ-PRIV-05 reads the key and the host, trimmed, the host without a closing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", " placeholder-key ");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", " https://eu.i.posthog.com/ ");

    expect(readAnalyticsEnv()).toEqual({
      key: "placeholder-key",
      host: "https://eu.i.posthog.com",
    });
  });

  it("REQ-PRIV-05 the EU host stands in when only the key is set", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "placeholder-key");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "");

    expect(readAnalyticsEnv().host).toBe("https://eu.i.posthog.com");
  });

  it("REQ-PRIV-05 reads each name as a literal property, the only form the bundler inlines", () => {
    const source = readFileSync(
      join(process.cwd(), "src/lib/analytics/public-env.ts"),
      "utf8",
    );

    expect(source).toContain("process.env.NEXT_PUBLIC_POSTHOG_KEY");
    expect(source).toContain("process.env.NEXT_PUBLIC_POSTHOG_HOST");
    expect(source).not.toMatch(/process\.env\s*\[/);
  });
});

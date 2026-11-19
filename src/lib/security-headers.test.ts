// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ANALYTICS_EU_HOST } from "@/lib/analytics/public-env";
import {
  ANALYTICS_HOSTS,
  DENIED_FEATURES,
  DEVELOPMENT_ONLY,
  TURNSTILE_HOST,
  WORKER_SOURCES,
  contentSecurityPolicy,
  permissionsPolicy,
  policyDirectives,
  securityHeaders,
  type PolicyMode,
} from "./security-headers";

const MODES: PolicyMode[] = ["production", "development"];

function directive(mode: PolicyMode, name: string): string[] {
  const found = policyDirectives(mode).filter(([key]) => key === name);
  expect(found, name).toHaveLength(1);
  return found[0]?.[1] ?? [];
}

describe("content security policy", () => {
  it("REQ-SEC-02 the production policy holds every directive with exactly its sources", () => {
    expect(contentSecurityPolicy("production")).toBe(
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "media-src 'self'",
        "connect-src 'self' https://eu.i.posthog.com https://eu-assets.i.posthog.com",
        "frame-src https://challenges.cloudflare.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
    );
  });

  it.each(MODES)(
    "REQ-SEC-02 no nonce, no hash and no strict-dynamic in the %s policy, which would switch 'unsafe-inline' off",
    (mode) => {
      const policy = contentSecurityPolicy(mode);
      expect(policy).not.toMatch(/'nonce-/);
      expect(policy).not.toMatch(/'sha(?:256|384|512)-/);
      expect(policy).not.toContain("'strict-dynamic'");
      expect(directive(mode, "script-src")).toContain("'unsafe-inline'");
      expect(directive(mode, "style-src")).toContain("'unsafe-inline'");
    },
  );

  it("REQ-SEC-02 'unsafe-eval' and the websocket are in the development policy only", () => {
    const production = contentSecurityPolicy("production");
    expect(production).not.toContain("unsafe-eval");
    expect(production).not.toMatch(/\bwss?:/);
    expect(directive("development", "script-src")).toContain(
      DEVELOPMENT_ONLY.script,
    );
    expect(directive("development", "connect-src")).toContain(
      DEVELOPMENT_ONLY.connect,
    );
    expect(DEVELOPMENT_ONLY).toEqual({
      script: "'unsafe-eval'",
      connect: "ws:",
    });
  });

  it("REQ-SEC-02 development changes nothing but those two sources", () => {
    const strip = (sources: string[]) =>
      sources.filter(
        (source) =>
          source !== DEVELOPMENT_ONLY.script &&
          source !== DEVELOPMENT_ONLY.connect,
      );
    expect(
      policyDirectives("development").map(([name, sources]) => [
        name,
        strip(sources),
      ]),
    ).toEqual(policyDirectives("production"));
  });

  it.each(MODES)(
    "REQ-SEC-02 no wildcard, no scheme-wide script source and no plain http host in the %s policy",
    (mode) => {
      for (const [name, sources] of policyDirectives(mode)) {
        for (const source of sources) {
          expect(source, name).not.toContain("*");
          expect(source, name).not.toMatch(/^http:/);
        }
      }
      const script = directive(mode, "script-src");
      for (const scheme of ["https:", "data:", "blob:"]) {
        expect(script).not.toContain(scheme);
      }
    },
  );

  it("REQ-SEC-02 Turnstile is the one foreign script and frame host, and scripts load from no analytics host", () => {
    expect(TURNSTILE_HOST).toBe("https://challenges.cloudflare.com");
    const foreign = (name: string) =>
      directive("production", name).filter((source) =>
        source.startsWith("https://"),
      );
    expect(foreign("script-src")).toEqual([TURNSTILE_HOST]);
    expect(foreign("frame-src")).toEqual([TURNSTILE_HOST]);
    expect(directive("production", "frame-src")).toEqual([TURNSTILE_HOST]);
  });

  it("REQ-SEC-02 REQ-PRIV-05 connections leave only for PostHog's EU hosts, the first being the host the analytics code uses", () => {
    expect(ANALYTICS_HOSTS[0]).toBe(ANALYTICS_EU_HOST);
    expect(
      directive("production", "connect-src").filter(
        (source) => source !== "'self'",
      ),
    ).toEqual([...ANALYTICS_HOSTS]);
  });

  it("REQ-SEC-02 no worker-src directive while no worker source is listed", () => {
    expect(WORKER_SOURCES).toEqual([]);
    for (const mode of MODES) {
      expect(contentSecurityPolicy(mode)).not.toContain("worker-src");
    }
  });
});

describe("security headers", () => {
  it.each(MODES)(
    "REQ-SEC-02 the %s headers are the policy and four more, each once",
    (mode) => {
      const headers = securityHeaders(mode);
      expect(headers.map(({ key }) => key)).toEqual([
        "Content-Security-Policy",
        "X-Content-Type-Options",
        "Referrer-Policy",
        "X-Frame-Options",
        "Permissions-Policy",
      ]);
      const value = (key: string) =>
        headers.find((header) => header.key === key)?.value;
      expect(value("Content-Security-Policy")).toBe(
        contentSecurityPolicy(mode),
      );
      expect(value("X-Content-Type-Options")).toBe("nosniff");
      expect(value("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(value("X-Frame-Options")).toBe("DENY");
      expect(value("Permissions-Policy")).toBe(permissionsPolicy());
      for (const header of headers) {
        expect(header.value).not.toMatch(/[\r\n]/);
      }
    },
  );

  it.each(MODES)(
    "REQ-SEC-02 no Strict-Transport-Security line in the %s headers: the host's own stays [T7SEN, 17 Nov 2026]",
    (mode) => {
      expect(
        securityHeaders(mode).map(({ key }) => key.toLowerCase()),
      ).not.toContain("strict-transport-security");
    },
  );

  it("REQ-SEC-02 the permissions policy denies the camera, the microphone and the location, and nothing the site uses", () => {
    const policy = permissionsPolicy();
    for (const feature of ["camera", "microphone", "geolocation"]) {
      expect(policy).toContain(`${feature}=()`);
    }
    // Copy address writes to the clipboard, the sound plays, and Turnstile's
    // frame is left whatever it asks for beyond the denied list.
    for (const used of [
      "clipboard-write",
      "clipboard-read",
      "autoplay",
      "fullscreen",
      "cross-origin-isolated",
      "encrypted-media",
    ]) {
      expect(DENIED_FEATURES).not.toContain(used);
      expect(policy).not.toContain(used);
    }
    expect(policy).toBe(
      DENIED_FEATURES.map((feature) => `${feature}=()`).join(", "),
    );
  });
});

describe("the config uses the builder", () => {
  it("REQ-SEC-02 next.config.ts sends the headers on every route and picks the mode from the phase", () => {
    const config = readFileSync("next.config.ts", "utf8");
    expect(config).toContain('from "./src/lib/security-headers"');
    expect(config).toContain('source: "/(.*)"');
    expect(config).toContain(
      'securityHeaders(isDevServer ? "development" : "production")',
    );
    expect(config).not.toMatch(/Strict-Transport-Security/i);
  });
});

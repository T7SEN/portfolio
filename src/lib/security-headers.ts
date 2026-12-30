// The headers every route answers with (REQ-SEC-02). next.config.ts imports
// this file, so it imports nothing itself and reads no environment.
//
// Every page is static, so no request exists to carry a nonce, and the inline
// scripts each page needs to hydrate have no hash a header could list. The
// policy is therefore the static one in the version-matched Next.js guide
// (content-security-policy.md, "Without Nonces"): inline scripts and styles
// are allowed and every other directive is tight. It stops framing, foreign
// hosts, base and form hijack and plugins. It does not stop an injected
// inline script.

export type PolicyMode = "production" | "development";

/** Turnstile's script and its frame (Cloudflare's content security policy page). */
export const TURNSTILE_HOST = "https://challenges.cloudflare.com";

/**
 * PostHog's EU hosts: events and replays go to the first, the remote config
 * JSON comes from the second. The library and its recorder are bundled, so
 * neither host serves a script.
 */
export const ANALYTICS_HOSTS = [
  "https://eu.i.posthog.com",
  "https://eu-assets.i.posthog.com",
] as const;

/**
 * Empty, so no worker-src directive is sent and workers fall back to
 * script-src, which allows no blob: address. The loader's scene draws in a
 * worker from the site's own files, which script-src allows. Add "'self'"
 * and "blob:" here only if a sweep of a production build shows a worker
 * blocked.
 */
export const WORKER_SOURCES: readonly string[] = [];

/**
 * What the development server needs on top: React rebuilds server error
 * stacks with eval there (the guide's note), and reloads arrive on a
 * websocket. Neither is ever part of the production policy.
 */
export const DEVELOPMENT_ONLY = {
  script: "'unsafe-eval'",
  connect: "ws:",
} as const;

export type PolicyDirective = readonly [name: string, sources: string[]];

export function policyDirectives(mode: PolicyMode): PolicyDirective[] {
  const development = mode === "development";
  const directives: PolicyDirective[] = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      [
        "'self'",
        // Never beside a hash or a nonce: either one makes browsers ignore
        // 'unsafe-inline', and no static page would hydrate.
        "'unsafe-inline'",
        ...(development ? [DEVELOPMENT_ONLY.script] : []),
        TURNSTILE_HOST,
      ],
    ],
    // The stylesheet is inlined as style elements (decision D-110).
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'"]],
    ["media-src", ["'self'"]],
    [
      "connect-src",
      [
        "'self'",
        ...ANALYTICS_HOSTS,
        ...(development ? [DEVELOPMENT_ONLY.connect] : []),
      ],
    ],
    ["frame-src", [TURNSTILE_HOST]],
  ];
  if (WORKER_SOURCES.length > 0) {
    directives.push(["worker-src", [...WORKER_SOURCES]]);
  }
  directives.push(
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
  );
  return directives;
}

export function contentSecurityPolicy(mode: PolicyMode): string {
  return policyDirectives(mode)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/**
 * Features the site never asks for, denied for the page and every frame in
 * it. Left alone on purpose: clipboard-write (Copy address), autoplay (the
 * sound) and everything Turnstile's frame may ask for that is not in this
 * list. Cloudflare's Turnstile pages name no feature its widget needs.
 */
export const DENIED_FEATURES = [
  "camera",
  "microphone",
  "geolocation",
  "payment",
  "usb",
  "serial",
  "bluetooth",
  "hid",
  "midi",
  "display-capture",
] as const;

export function permissionsPolicy(): string {
  return DENIED_FEATURES.map((feature) => `${feature}=()`).join(", ");
}

export type Header = { key: string; value: string };

/**
 * No Strict-Transport-Security line: the host sends its own, and a second one
 * with includeSubDomains would bind every subdomain.
 */
export function securityHeaders(mode: PolicyMode): Header[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(mode) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: permissionsPolicy() },
  ];
}

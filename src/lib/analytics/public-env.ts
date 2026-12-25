// The one place that reads the two public analytics names. Each read is a
// literal property read, because the bundler replaces only that form with
// the value at build time; a read by a computed name would be empty in the
// browser. Both names exist only in Production (REQ-PRIV-05), so everywhere
// else the key is null and analytics does nothing, apart from the browser
// tests' build, which carries a placeholder key.

/** PostHog's EU ingestion host, the project's region (REQ-PRIV-05). */
export const ANALYTICS_EU_HOST = "https://eu.i.posthog.com";

export type AnalyticsEnv = {
  /** Null where no key is set: development, previews and unit tests. */
  key: string | null;
  host: string;
};

function clean(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export function readAnalyticsEnv(): AnalyticsEnv {
  const key = clean(process.env.NEXT_PUBLIC_POSTHOG_KEY);
  const host = clean(process.env.NEXT_PUBLIC_POSTHOG_HOST);
  return {
    key: key === "" ? null : key,
    host: host === "" ? ANALYTICS_EU_HOST : host.replace(/\/+$/, ""),
  };
}

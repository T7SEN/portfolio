// The one place that reads the security check's public site key. A literal
// property read, because the bundler replaces only that form with the value
// at build time; a read by a computed name would be empty in the browser.

/** Null where no site key is set: the form then says it is not set up. */
export function readTurnstileSiteKey(): string | null {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const clean = typeof key === "string" ? key.trim() : "";
  return clean === "" ? null : clean;
}

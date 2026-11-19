import type { BrowserContext } from "@playwright/test";

import { interceptAnalytics, withCardAnswered } from "./analytics";
import { stubTurnstile } from "./contact";

/**
 * For specs that are not about analytics, the analytics card or the form
 * (P6): every request to PostHog is answered here, Cloudflare's script is a
 * stand-in and the card counts as answered. So nothing leaves the machine on
 * the e2e build, whose pages hold a placeholder PostHog key and the form
 * (REQ-PRIV-05, D-193), and nothing new lies over the page being measured.
 * Call before page.goto.
 */
export async function quietServices(context: BrowserContext): Promise<void> {
  await interceptAnalytics(context, { mode: "quiet" });
  await stubTurnstile(context);
  await withCardAnswered(context);
}

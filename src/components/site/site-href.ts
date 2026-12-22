import type { ArrowDirection } from "./arrow-icon";

// Plain helpers, apart from the link itself (a client component), so server
// components can still call them.

/** A page or fragment of this site; anything else leaves it. */
export function isOnSite(href: string) {
  return isPagePath(href) || href.startsWith("#");
}

/** A page of this site, reached through next/link. */
export function isPagePath(href: string) {
  return href.startsWith("/") && !href.startsWith("//");
}

/** The arrow a link carries: forward inside the site, out of it otherwise. */
export function arrowFor(href: string): ArrowDirection {
  return isOnSite(href) ? "forward" : "out";
}

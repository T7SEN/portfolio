/**
 * Whether a move to another page has begun while this one is still on screen
 * (REQ-NAV-06, D-239). The router drops a move under way when anything writes
 * the address, so the home page's address (section-address-session.ts) waits
 * while this says so. Every link the router follows calls begin: the page
 * links (site-anchor.tsx), the bar's home link, the menu's study rows and
 * the palette.
 */
let leaving = false;

export const pageLeave = {
  /**
   * A move to href starts. The last move decides: the router drops the one
   * before it, so a move to the page on screen takes a leave back.
   */
  begin(href: string) {
    const { pathname } = new URL(href, window.location.href);
    leaving = pathname !== window.location.pathname;
  },
  isLeaving: () => leaving,
  /** The page is here to stay: just shown, or the move was taken back. */
  reset() {
    leaving = false;
  },
};

// The marks the bar reads on the pages and sets on itself, plain names with
// no code behind them, so a server component can use them.

/** The page's name for the bar, on one element of every page. */
export const BAR_PAGE_ATTRIBUTE = "data-bar-page";

/** A home chapter's number in the story ("02"), beside its rail name. */
export const BAR_NUMBER_ATTRIBUTE = "data-bar-number";

/**
 * Set on the bar while it holds on screen: once its script runs, wherever it
 * leaves enough of the screen to the page (bar-place.ts, mayHold).
 */
export const BAR_LIVE = "data-live";
/** The page has moved under the bar, which has its ground and the place. */
export const BAR_STUCK = "data-stuck";
/** The page is being read downwards, so the bar is out of the way. */
export const BAR_AWAY = "data-away";

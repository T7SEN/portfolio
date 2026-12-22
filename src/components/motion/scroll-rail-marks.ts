// The marks the pages carry for the scroll rail (D-228, REQ-MOT-08), plain
// names with no code behind them, so a server component can set them and
// the rail's chunk reads them only once it loads.

/** A named part of a page: the rail marks it, with the value as its name. */
export const RAIL_PART_ATTRIBUTE = "data-rail-part";

/**
 * A stretch of the page with its own tone: "field" where the field is
 * drawn, so the rail takes the glow. A stretch with none reads as "read".
 */
export const RAIL_TONE_ATTRIBUTE = "data-rail-tone";

/** A light picture: over it the rail turns dark with a glow ring. */
export const RAIL_LIGHT_ATTRIBUTE = "data-rail-light";

/** A stretch whose screen holds still while the scroll runs: no rail. */
export const RAIL_HOLD_ATTRIBUTE = "data-rail-hold";

/**
 * Set on html when the rail cannot start, which gives the native scrollbar
 * back (globals.css hides it from the first paint on a fine pointer).
 */
export const NATIVE_SCROLLBAR_ATTRIBUTE = "data-native-scrollbar";

/** The rail and the CSS that hides the native bar both ask this. */
export const RAIL_POINTER_QUERY = "(pointer: fine)";

// The attributes the page reveals read and write (REQ-MOT-05). They live in
// their own module, so a first-load island such as the count up can read
// them without bringing in the reveals, which load after first content.

/** On a block that rises and fades in once, as a whole, below the first screen. */
export const REVEAL_BLOCK = "data-reveal";

/**
 * Set by the reveals' script only, while it holds a title or a block hidden
 * below the screen, and removed the moment its reveal plays or is undone.
 * The static HTML never carries it, so with scripts off every word shows.
 */
export const REVEAL_WAITING = "data-reveal-waiting";

/**
 * On main while the reveals run: "rise", or "fade" in calm mode and under
 * reduced motion.
 */
export const REVEALS_MODE = "data-reveals";

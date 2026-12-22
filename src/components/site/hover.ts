import { cx } from "./class-names";

// Hover and focus (REQ-MOT-04). Tailwind 4's hover variant applies only
// under @media (hover: hover), so nothing sticks after a tap, and keyboard
// focus (focus-visible) gets the same effect. A lift is a translate, never a
// margin or a size, so nothing round it moves and every target keeps its
// size. Calm mode (the calm variant, html[data-calm]) and OS reduced motion
// keep the colour and the light and drop every movement, so those overrides
// are important: they win over any hover, focus or press (REQ-A11Y-03,
// REQ-A11Y-04). Colours keep their 150 ms. Every class is written out whole,
// since Tailwind finds classes by reading the source.

/**
 * A pill or a boxed link: lifts 2 px on hover and focus, a press sinks it back
 * to 97 percent. Its forward arrow takes PILL_ARROW (group/pill).
 */
export const PILL_MOTION = cx(
  "group/pill [transition:color_150ms_cubic-bezier(0.4,0,0.2,1),background-color_150ms_cubic-bezier(0.4,0,0.2,1),border-color_150ms_cubic-bezier(0.4,0,0.2,1),translate_300ms_cubic-bezier(0.16,1,0.3,1),scale_200ms_cubic-bezier(0.16,1,0.3,1),box-shadow_350ms_cubic-bezier(0.16,1,0.3,1)]",
  "hover:-translate-y-0.5 focus-visible:-translate-y-0.5",
  "active:translate-y-0 active:scale-97 active:[transition-duration:100ms,100ms,100ms,80ms,80ms,80ms]",
  "disabled:translate-none! disabled:scale-none! disabled:shadow-none! disabled:ring-0!",
  "calm:translate-none! calm:scale-none! motion-reduce:translate-none! motion-reduce:scale-none!",
);

/** The soft glow under an outline or quiet pill, with a faint 1 px glow ring. */
export const PILL_GLOW = cx(
  "hover:shadow-[0_10px_24px_-12px_color-mix(in_oklab,var(--color-glow)_70%,transparent)] focus-visible:shadow-[0_10px_24px_-12px_color-mix(in_oklab,var(--color-glow)_70%,transparent)]",
  "hover:ring-1 hover:ring-glow/25 focus-visible:ring-1 focus-visible:ring-glow/25",
  "active:shadow-[0_4px_12px_-8px_color-mix(in_oklab,var(--color-glow)_70%,transparent)] active:ring-0",
);

/** The primary pill's glow: stronger, with no ring round its own glow fill. */
export const PILL_GLOW_PRIMARY = cx(
  "hover:shadow-[0_12px_30px_-10px_color-mix(in_oklab,var(--color-glow)_85%,transparent)] focus-visible:shadow-[0_12px_30px_-10px_color-mix(in_oklab,var(--color-glow)_85%,transparent)]",
  "active:shadow-[0_4px_12px_-8px_color-mix(in_oklab,var(--color-glow)_70%,transparent)]",
);

/**
 * A pill's forward or out arrow nudges 3 px along the line. A transform, not
 * the translate property, so the arrow's own right-to-left mirror
 * (rtl:-scale-x-100) turns the nudge too and it always points onward.
 */
export const PILL_ARROW = cx(
  "transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
  "group-hover/pill:transform-[translateX(3px)] group-focus-visible/pill:transform-[translateX(3px)]",
  "group-disabled/pill:transform-none! calm:transform-none! motion-reduce:transform-none!",
);

/**
 * A link's two lines, drawn as backgrounds on an inline box inside its
 * words. The underline is 1 px in the text colour, so it follows the words to
 * paper on hover, as before; the glow line is 2 px over it, drawn from the
 * inline start in 0.45 s and running out at the end in 0.3 s. Both are
 * backgrounds because a text decoration paints over a background, and would
 * show through the glow. An inline box's bottom sits the font's descent under
 * the baseline (Geist and Geist Mono: 0.295 em, rounded to whole pixels), so
 * both lines start 2 px under the baseline, where underline-offset-2 drew the
 * underline, at any size and however the link is laid out. A press shows the
 * glow whole at once. In calm mode it never draws: it lies whole and fades in
 * as colour, through Tailwind's registered --tw-gradient-from (from-glow).
 */
export const LINK_LINE = cx(
  "from-glow [background-repeat:no-repeat]",
  "[background-image:linear-gradient(var(--tw-gradient-from),var(--tw-gradient-from)),linear-gradient(currentColor,currentColor)]",
  "[background-size:var(--line-draw,0%)_2px,var(--line-rest,0%)_1px]",
  "[--line-start:0%] [--line-end:100%] rtl:[--line-start:100%] rtl:[--line-end:0%]",
  "[background-position:var(--line-end)_calc(100%_+_4px_-_round(0.295em,1px)),0_calc(100%_+_3px_-_round(0.295em,1px))]",
  "transition-[background-size,--tw-gradient-from] duration-300 ease-[cubic-bezier(0.33,1,0.68,1)]",
  "group-hover/link:[--line-draw:100%] group-hover/link:[background-position-x:var(--line-start),0] group-hover/link:duration-450",
  "group-focus-visible/link:[--line-draw:100%] group-focus-visible/link:[background-position-x:var(--line-start),0] group-focus-visible/link:duration-450",
  "group-active/link:[--line-draw:100%] group-active/link:[background-position-x:var(--line-start),0] group-active/link:duration-0",
  "calm:[--line-draw:100%]! calm:from-transparent calm:duration-200! calm:ease-out",
  "calm:group-hover/link:from-glow calm:group-focus-visible/link:from-glow calm:group-active/link:from-glow",
);

/**
 * On a link's words: the underline at rest, drawn by LINK_LINE inside them,
 * so it stops at the words and never runs under the arrow (D-129). A link
 * without it (the footer's) shows only the glow line.
 */
export const LINK_UNDERLINED = "[--line-rest:100%]";

/** A link's arrow nudges 4 px onward; mirrored with the arrow (PILL_ARROW). */
export const LINK_ARROW = cx(
  "[transition:transform_250ms_cubic-bezier(0.16,1,0.3,1),opacity_150ms_cubic-bezier(0.4,0,0.2,1)]",
  "group-hover/link:transform-[translateX(4px)] group-focus-visible/link:transform-[translateX(4px)]",
  "group-hover/link:[transition-duration:350ms,150ms] group-focus-visible/link:[transition-duration:350ms,150ms]",
  "calm:transform-none! motion-reduce:transform-none!",
);

/** A press on a link: the words go to paper with the line, as a tap shows. */
export const LINK_PRESS = "group/link active:text-paper";

/**
 * A card (short study, offer, previous and next): how it moves. CARD_LIFT
 * lifts it 3 px with a glow border on hover; a card that is a link or holds
 * one adds its own focus and press.
 */
export const CARD_MOTION = cx(
  "[transition:translate_450ms_cubic-bezier(0.16,1,0.3,1),border-color_300ms_cubic-bezier(0.4,0,0.2,1),box-shadow_450ms_cubic-bezier(0.16,1,0.3,1),scale_200ms_cubic-bezier(0.16,1,0.3,1)]",
  "calm:translate-none! calm:scale-none! motion-reduce:translate-none! motion-reduce:scale-none!",
);

export const CARD_LIFT =
  "hover:-translate-y-[3px] hover:border-glow/45 hover:shadow-[0_20px_44px_-28px_color-mix(in_oklab,var(--color-glow)_60%,transparent)]";

/** The same lift for keyboard focus on a card that is itself the link. */
export const CARD_FOCUS =
  "focus-visible:-translate-y-[3px] focus-visible:border-glow/45 focus-visible:shadow-[0_20px_44px_-28px_color-mix(in_oklab,var(--color-glow)_60%,transparent)]";

/** A press on a card that is itself the link: it settles and sinks a little. */
export const CARD_PRESS =
  "active:translate-y-0 active:scale-[0.985] active:border-glow/60 active:[transition-duration:100ms]";

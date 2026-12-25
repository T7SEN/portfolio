import { Fragment } from "react";

import { cx, MONO_CAPS } from "./class-names";

/**
 * muted: chapter and study labels, metric labels. violet: the eyebrow and
 * small accents (violet on void 5.08 to 1). glow: the label of a card
 * that stands out (the offers, the privacy page's summary, the new site in
 * the comparison on /v1).
 */
export type LabelTone = "muted" | "violet" | "glow";

/** xs: 12 px, tighter (metric labels, notes under a link). sm: 12 px. md: 13 px (the eyebrow). */
export type LabelSize = "xs" | "sm" | "md";

type LabelProps = {
  /**
   * The words, in sentence case: the style sets the capitals, so a screen
   * reader reads words, not letters. Two or more are joined by a middle dot
   * ("All work · No 3D").
   */
  parts: readonly [string, ...string[]];
  /**
   * A home chapter's number, shown before a slash ("01 / Field"). It is for
   * sighted readers only, so a heading reads as the chapter's name alone.
   */
  number?: string;
  as?: "p" | "span" | "div" | "h2" | "h3" | "dt";
  tone?: LabelTone;
  size?: LabelSize;
  id?: string;
  className?: string;
  /**
   * Lays a denser plate of void behind the words, over the page's own
   * (globals.css, the dense plate): for violet words the field can light
   * from behind, the hero's eyebrow, which the dot glides past (D-128).
   */
  dense?: boolean;
};

const TONES: Record<LabelTone, string> = {
  muted: "text-muted",
  violet: "text-violet",
  glow: "text-glow",
};

// From the preview: chapter labels and the eyebrow track 0.16em, study labels
// 0.14em, the metric labels 0.1em. No label is under 12 px (D-238), so xs and
// sm differ in their tracking alone.
const SIZES: Record<LabelSize, string> = {
  xs: "text-xs leading-[1.4] tracking-[0.1em]",
  sm: "text-xs leading-[1.4] tracking-[0.14em]",
  md: "text-label tracking-[0.16em]",
};

const CHAPTER_SIZES: Record<LabelSize, string> = {
  ...SIZES,
  sm: "text-xs leading-[1.4] tracking-[0.16em]",
};

export function Label({
  parts,
  number,
  as: Tag = "p",
  tone = "muted",
  size = "sm",
  id,
  className,
  dense = false,
}: LabelProps) {
  return (
    <Tag
      id={id}
      className={cx(
        MONO_CAPS,
        TONES[tone],
        (number === undefined ? SIZES : CHAPTER_SIZES)[size],
        dense && "relative isolate",
        className,
      )}
    >
      {dense && (
        <span
          aria-hidden="true"
          data-part="dense-plate"
          className="pointer-events-none absolute -inset-1 -z-10"
        />
      )}
      {number !== undefined && <span aria-hidden="true">{`${number} / `}</span>}
      {parts.map((part, index) => (
        <Fragment key={index}>
          {/* The dot is hidden; the spaces round it stay, so the words never
              run together for a screen reader. */}
          {index > 0 && (
            <>
              {" "}
              <span aria-hidden="true">·</span>{" "}
            </>
          )}
          {part}
        </Fragment>
      ))}
    </Tag>
  );
}

import type { ReactNode } from "react";

import { cx, LINK_HOVER } from "./class-names";
import { LINK_ARROW, LINK_LINE, LINK_PRESS, LINK_UNDERLINED } from "./hover";
import { SiteAnchor } from "./site-anchor";
import { isOnSite } from "./site-href";

/**
 * inline: the main link, in the text colour, underlined, with a glow arrow.
 * muted: the lighter link beside it, muted and underlined ("arche-lab.tech").
 * footer: no underline; an arrow to another site shows at rest, an arrow to a
 * page of this site only on hover and focus (decision D-010).
 * On hover and focus every link draws a glow line over its underline from the
 * inline start and nudges its arrow on (REQ-MOT-04).
 */
export type TextLinkVariant = "inline" | "muted" | "footer";

type TextLinkProps = {
  href: string;
  children: ReactNode;
  variant?: TextLinkVariant;
  className?: string;
  /**
   * A name for assistive technology when the words alone repeat down a list.
   * It must hold the visible words (WCAG 2.5.3, label in name).
   */
  "aria-label"?: string;
  /**
   * Classes for the words' own box, which carries the underline: a phone
   * form drops it with max-sm:[--line-rest:0%].
   */
  wordsClassName?: string;
};

type LinkWordsProps = {
  children: ReactNode;
  /** The 1 px underline at rest; without it only the glow line draws. */
  underlined?: boolean;
  className?: string;
};

/**
 * A link's words with the glow line drawn over them on hover and focus
 * (REQ-MOT-04), for links that are not a TextLink: the breadcrumb, the study
 * contents, the menu's page links, the mail links. The link itself takes
 * LINK_PRESS (group/link). The words' box may be a flex item; the line's own
 * box inside it stays inline, so both lines keep to the baseline (LINK_LINE).
 */
export function LinkWords({
  children,
  underlined = false,
  className,
}: LinkWordsProps) {
  return (
    <span
      data-part="link-words"
      className={cx(underlined && LINK_UNDERLINED, className)}
    >
      <span data-part="link-line" className={LINK_LINE}>
        {children}
      </span>
    </span>
  );
}

const VARIANTS: Record<TextLinkVariant, string> = {
  inline: "text-text",
  muted: "text-muted",
  footer: "inline-flex min-h-11 items-center text-text",
};

export function TextLink({
  href,
  children,
  variant = "inline",
  className,
  "aria-label": name,
  wordsClassName,
}: TextLinkProps) {
  const onSite = isOnSite(href);
  const hideAtRest = variant === "footer" && onSite;

  // The arrow tells where the link goes, inside the site or out of it, and
  // it mirrors on right-to-left pages. It sits beside the words' box, so the
  // underline stops at the words (LINK_UNDERLINED). A line may break
  // before an inline-block, so the arrow sits in a no-wrap box that a word
  // joiner (U+2060) ties to the last word: they reach a new line together.
  const arrow = (
    <span
      aria-hidden="true"
      className="whitespace-nowrap before:content-['\2060']"
    >
      <span
        data-part="link-arrow"
        className={cx(
          "ms-1 inline-block rtl:-scale-x-100",
          LINK_ARROW,
          variant !== "muted" && "text-glow",
          hideAtRest &&
            "opacity-0 group-hover/link:opacity-100 group-focus-visible/link:opacity-100",
        )}
      >
        {onSite ? "→" : "↗"}
      </span>
    </span>
  );

  return (
    <SiteAnchor
      href={href}
      className={cx(VARIANTS[variant], LINK_HOVER, LINK_PRESS, className)}
      aria-label={name}
    >
      <LinkWords underlined={variant !== "footer"} className={wordsClassName}>
        {children}
      </LinkWords>
      {arrow}
    </SiteAnchor>
  );
}

import type { ButtonHTMLAttributes, ReactNode } from "react";

import { ArrowIcon } from "./arrow-icon";
import { cx, HAIRLINE, HAIRLINE_STRONG } from "./class-names";
import { PILL_ARROW, PILL_GLOW, PILL_GLOW_PRIMARY, PILL_MOTION } from "./hover";
import { SiteAnchor } from "./site-anchor";
import { arrowFor } from "./site-href";

/**
 * primary: the one lavender action (glow fill, void text, 7.39 to 1).
 * outline: a secondary action with a firmer hairline.
 * quiet: controls and corner pills with the faint hairline.
 */
export type PillVariant = "primary" | "outline" | "quiet";

/**
 * lg: 52 px, the hero's actions. md: 44 px, Geist 14 px. sm: 44 px, Geist
 * Mono 12 px (Skip intro, the corner and footer pills). bar: 44 px, Geist
 * 14 px medium, the bar's controls (Sound, the palette's button and Menu, an
 * icon alone) and the menu's Close.
 */
export type PillSize = "lg" | "md" | "sm" | "bar";

/** auto: forward or out after the words, by the link's address; down: before them. */
export type PillArrow = "auto" | "down" | "none";

const VARIANTS: Record<PillVariant, string> = {
  // Brightens to paper like every link; void on paper is 18.33 to 1.
  primary: cx(
    "bg-glow font-semibold text-void hover:bg-paper focus-visible:bg-paper",
    PILL_GLOW_PRIMARY,
  ),
  outline: cx(
    "border font-medium text-text hover:border-edge hover:text-paper focus-visible:text-paper",
    HAIRLINE_STRONG,
    PILL_GLOW,
  ),
  quiet: cx(
    "border text-text hover:border-edge hover:text-paper focus-visible:text-paper",
    HAIRLINE,
    PILL_GLOW,
  ),
};

// Each is at least 44 by 44 CSS px. A minimum height, not a fixed one, so a
// label that wraps at 200% zoom grows the pill instead of spilling out.
const SIZES: Record<PillSize, string> = {
  lg: "min-h-13 px-6.5 py-2 text-[0.9375rem]",
  md: "min-h-11 px-4 py-1.5 text-sm",
  sm: "min-h-11 px-4 py-1.5 font-mono text-xs tracking-[0.06em]",
  bar: "min-h-11 px-4 py-1.5 text-sm font-medium",
};

const GAPS: Record<PillSize, string> = {
  lg: "gap-2.5",
  md: "gap-2.5",
  sm: "gap-2",
  bar: "gap-2",
};

const ARROW_SIZES: Record<PillSize, string> = {
  lg: "size-4",
  md: "size-3.5",
  sm: "size-3.5",
  bar: "size-3.5",
};

type PillStyle = { variant?: PillVariant; size?: PillSize };

/**
 * The pill's classes, for a control that draws its own inside (the Calm
 * switch, the bar's Sound, Ctrl K and Menu). gap: false leaves the space
 * between icon and words to the caller, since two gap classes on one element
 * would fight. Hover and focus lift it with a glow, a press sinks it
 * (PILL_MOTION, REQ-MOT-04); a forward arrow inside takes PILL_ARROW.
 */
export function pillClassName({
  variant = "outline",
  size = "md",
  gap = true,
}: PillStyle & { gap?: boolean } = {}) {
  return cx(
    "inline-flex min-w-11 cursor-pointer items-center justify-center rounded-full text-center leading-tight",
    PILL_MOTION,
    VARIANTS[variant],
    SIZES[size],
    gap && GAPS[size],
  );
}

type PillLinkProps = PillStyle & {
  href: string;
  children: ReactNode;
  /** Defaults to auto on primary pills and none on the others. */
  arrow?: PillArrow;
  className?: string;
};

export function PillLink({
  href,
  children,
  variant = "outline",
  size = "md",
  arrow = variant === "primary" ? "auto" : "none",
  className,
}: PillLinkProps) {
  const iconClass = ARROW_SIZES[size];

  return (
    <SiteAnchor
      href={href}
      className={cx(pillClassName({ variant, size }), className)}
    >
      {arrow === "down" && <ArrowIcon direction="down" className={iconClass} />}
      {children}
      {arrow === "auto" && (
        <ArrowIcon
          direction={arrowFor(href)}
          className={cx(iconClass, PILL_ARROW)}
        />
      )}
    </SiteAnchor>
  );
}

type PillButtonProps = PillStyle &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "type"> & {
    children: ReactNode;
    className?: string;
    type?: "button" | "submit";
  };

export function PillButton({
  variant = "outline",
  size = "md",
  className,
  type = "button",
  children,
  ...rest
}: PillButtonProps) {
  return (
    <button
      type={type}
      className={cx(pillClassName({ variant, size }), className)}
      {...rest}
    >
      {children}
    </button>
  );
}

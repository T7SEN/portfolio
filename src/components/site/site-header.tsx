"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { MenuButton } from "@/components/interface/menu-button";
import { PaletteButton } from "@/components/interface/palette-button";
import { SoundToggle } from "@/components/sound/sound-toggle";
import { site } from "@/content/site";
import { requestEggAloud } from "@/components/interface/egg-refusal";
import { bindLongPress } from "@/lib/eggs";
import { pageLeave } from "@/lib/page-leave";

import { BarGround } from "./bar-ground";
import { cx, LINK_HOVER } from "./class-names";
import { Container } from "./container";
import { Logo } from "./logo";
import { useNavTypes } from "./site-anchor";
import { Wordmark } from "./wordmark";

/** Set on the bar while any of it is on screen. */
const IN_VIEW = "data-in-view";

type HomeLinkProps = {
  /** The long press that plays the logo egg; off in the menu, which covers the field. */
  egg?: boolean;
  className?: string;
};

/**
 * The bar's home link: the mark and the wordmark. A long press plays the
 * logo egg, the field re-forming into the T7 mark (REQ-NAV-05), and the click
 * after it is swallowed; a normal click still goes home.
 */
export function HomeLink({ egg = true, className }: HomeLinkProps) {
  const pathname = usePathname();
  const types = useNavTypes("/");
  const link = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const element = link.current;
    if (!egg || element === null) return;
    return bindLongPress(element, () => {
      requestEggAloud("mark");
    });
  }, [egg]);

  return (
    <Link
      ref={link}
      href="/"
      transitionTypes={types}
      onNavigate={() => pageLeave.begin("/")}
      aria-label={site.names.logoLink}
      aria-current={pathname === "/" ? "page" : undefined}
      // iOS opens a link's preview on a long press; the callout off keeps
      // the press for the logo egg.
      className={cx(
        "inline-flex min-h-11 shrink-0 items-center gap-1.5 text-text [-webkit-touch-callout:none] sm:gap-3",
        LINK_HOVER,
        className,
      )}
    >
      <Logo variant="light" className="h-5 w-auto sm:h-6" />
      <Wordmark size="bar" />
    </Link>
  );
}

// Every control is one 44 px row on every width, so the bar's height is set by
// its padding alone and hero.tsx allows for it exactly: 68 px below 1024 px,
// 100 px from 1024 px. Below 640 px the sound, palette and menu controls are 44
// px squares, so the row holds beside the logo at 320 px; anything wider
// (larger text, more spacing) wraps instead of scrolling sideways (WCAG
// 1.4.10). With scripts off, sound and the palette are hidden,
// since neither can work, and Menu becomes a link to the footer's links. The
// sound toggle's one-time hint is laid over the page under its pill, so it
// never changes these heights.
//
// Once its script runs the bar holds on screen (position sticky, so it keeps
// its place in the page and nothing shifts): slimmer than in the page, out of
// the way while the page is read downwards and back on the first scroll up
// (bar-session.ts, globals.css). Where larger text wraps it, or it would take
// too much of a small screen, it scrolls away with the page instead
// (bar-place.ts, mayHold), as it does with scripts off.
//
// During a move between pages the bar holds still (REQ-MOT-01), but only
// while some of it is on screen: a bar named off screen would fly in from
// above, so one that is out of the way comes in with the new page.
// globals.css names it only while a move runs.
export function SiteHeader() {
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = bar.current;
    if (element === null || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      // The newest: a busy page can queue more than one.
      const isInView = entries.at(-1)?.isIntersecting ?? false;
      element.toggleAttribute(IN_VIEW, isInView);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      element.removeAttribute(IN_VIEW);
    };
  }, []);

  return (
    <header ref={bar} data-part="site-bar">
      <BarGround bar={bar} />
      <Container
        width="full"
        className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2 py-3 sm:gap-x-4 lg:py-7"
      >
        <HomeLink />
        <nav aria-label={site.names.siteControls}>
          <ul className="flex flex-wrap items-center justify-end gap-1 sm:gap-2.5">
            <li className="relative flex noscript:hidden">
              <SoundToggle variant="bar" />
            </li>
            <li className="flex noscript:hidden">
              <PaletteButton />
            </li>
            <li className="flex">
              <MenuButton />
            </li>
          </ul>
        </nav>
      </Container>
    </header>
  );
}

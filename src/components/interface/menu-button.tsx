"use client";

import { useSyncExternalStore } from "react";

import { cx } from "@/components/site/class-names";
import { pillClassName } from "@/components/site/pill";
import { site } from "@/content/site";
import { overlayStore } from "@/lib/overlay-store";

import { MenuIcon } from "./menu-icons";
import { preloadOverlay } from "./overlays";

const preload = () => preloadOverlay("menu");

/**
 * The icon alone, a 44 px round control, the phone's rounded square below
 * 640 px like Sound and the palette there [T7SEN, 22 Nov 2026] (D-227). The
 * menu's Close, in the same place, turns its lines into a cross.
 */
export const MENU_CONTROL = cx(
  pillClassName({ variant: "quiet", size: "bar", gap: false }),
  "size-11 px-0 max-sm:rounded-xl",
  // The quiet pill's hover (PILL_MOTION and PILL_GLOW in hover.ts), held
  // while one control hands over to the other: Close as the menu opens on a
  // raised Menu, Menu as the menu closes on a raised Close, until the
  // pointer or focus takes over (data-hover-held, menu-sweep.ts). Calm
  // keeps it still, as PILL_MOTION does.
  "data-[hover-held]:-translate-y-0.5 data-[hover-held]:border-edge data-[hover-held]:text-paper",
  "data-[hover-held]:shadow-[0_10px_24px_-12px_color-mix(in_oklab,var(--color-glow)_70%,transparent)] data-[hover-held]:ring-1 data-[hover-held]:ring-glow/25",
);

/**
 * The bar's Menu control: the two-line icon, named Menu (REQ-NAV-03). It
 * opens the menu dialog, and a second press while the menu's code is still
 * loading closes it again (once open, the menu's own close takes over).
 * With scripts off the button is hidden and a link of the same look takes
 * its place, to the footer's site links, so the fast path needs no script.
 */
export function MenuButton() {
  const overlay = useSyncExternalStore(
    overlayStore.subscribe,
    overlayStore.getSnapshot,
    overlayStore.getServerSnapshot,
  );

  // The wrappers carry the switch, so no display utility fights the pill's.
  return (
    <>
      <span className="contents noscript:hidden">
        <button
          type="button"
          aria-label={site.controls.menu}
          aria-haspopup="dialog"
          aria-expanded={overlay === "menu"}
          data-part="menu-button"
          onClick={() => overlayStore.toggle("menu")}
          onPointerEnter={preload}
          onFocus={preload}
          className={MENU_CONTROL}
        >
          <MenuIcon className="size-5" />
        </button>
      </span>
      <span className="hidden noscript:contents">
        <a
          href={`#${site.siteLinksId}`}
          aria-label={site.controls.menu}
          data-part="menu-link"
          className={MENU_CONTROL}
        >
          <MenuIcon className="size-5" />
        </a>
      </span>
    </>
  );
}

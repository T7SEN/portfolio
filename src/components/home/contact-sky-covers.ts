import { PLATE_PAD } from "@/components/story/story-veil";

import type { Cover } from "./contact-sky-session";

/** The bar on screen: its height and place are the same on every page. */
const BAR = 'header[data-part="site-bar"][data-live]';

/**
 * What stands in front of the contact sky, in the screen's px: the contact
 * panel and the page's text. The text is where the story lays its plates
 * (story-runner.ts), less the room each has round its words, read from the
 * place written on it: tier 3 hides the plates' layer, so there they have
 * no box of their own, and its words need the constellations' names kept
 * off them all the same.
 * The bar's strip along the top counts whether the bar is there or out of the
 * way, so a name never moves as it comes and goes.
 */
export function skyCovers(section: Element, win: Window = window): Cover[] {
  const covers: Cover[] = [];
  const panel = section.querySelector('[data-stage="contact"]');
  if (panel !== null) covers.push(panel.getBoundingClientRect());
  const bar = win.document.querySelector<HTMLElement>(BAR);
  if (bar !== null) {
    const cut = -Number.parseFloat(win.getComputedStyle(bar).top) || 0;
    const { clientWidth: right } = win.document.documentElement;
    covers.push({ left: 0, top: 0, right, bottom: bar.offsetHeight - 2 * cut });
  }
  const plates = win.document.querySelectorAll<HTMLElement>(
    '[data-part="veil-plates"] > *',
  );
  for (const { style } of plates) {
    const left = Number.parseFloat(style.left) - win.scrollX;
    const top = Number.parseFloat(style.top) - win.scrollY;
    covers.push({
      left: left + PLATE_PAD,
      top: top + PLATE_PAD,
      right: left + Number.parseFloat(style.width) - PLATE_PAD,
      bottom: top + Number.parseFloat(style.height) - PLATE_PAD,
    });
  }
  return covers;
}

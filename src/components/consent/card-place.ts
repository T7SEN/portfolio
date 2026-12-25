import { SLIDE_MOVED } from "../home/pass-slide";

/**
 * The hero's controls (See the work, Send a message, Skip intro, the Calm
 * switch). The card never lies over one of them: where it would, it gives
 * way until the page has scrolled them clear (REQ-NAV-01).
 */
export const KEEP_CLEAR = '[data-chapter="hero"] :is(a, button)';

/**
 * The contact form's last row: the security check and Send. The card never
 * lies over it, the same rule as the hero's controls. It hides only there,
 * not wherever Send is on the screen: at 1280 by 800 that is every scroll of
 * /contact, which would then show no notice at all (D-204).
 * Looked for at every measuring: the form takes the row away with a sent
 * message and draws a new one for the next.
 */
export const KEEP_CLEAR_OF_SEND = "[data-contact-send-row]";

/**
 * The making-of slide's previous and next buttons with the hint between them
 * (pass-viewer.tsx), which stay near the screen's foot for the whole slide.
 * Each by itself, since their row is as wide as the screen and the card may
 * lie over its empty end.
 * Looked for at every measuring: the row is only there once the slide's
 * script has built it, and goes with calm mode.
 */
export const KEEP_CLEAR_OF_SLIDE =
  '[data-part="pass-previous"], [data-part="pass-next"], [data-part="pass-hint"]';

/** On the card while it gives way: it is there, but neither seen nor reached. */
export const GIVE_WAY_ATTRIBUTE = "data-give-way";

/** On the html element while the card shows; globals.css reads it. */
export const CARD_SHOWN_ATTRIBUTE = "data-consent-card";
/**
 * The room the card takes from the screen's foot, on the html element for as
 * long as the page has a card, giving way or not. The footer keeps that room
 * under its last row (globals.css); were it to come and go with the card,
 * the page's height would change in the middle of a scroll, and the story
 * would measure itself again each time.
 */
export const CARD_ROOM_PROPERTY = "--consent-card-room";

// The focus ring: 2 px drawn 3 px clear of the element (globals.css), and a
// little air, so a focused control scrolled clear of the card shows whole.
const RING_ROOM = 8;

type Box = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

/** Whether two boxes share any area. A box with no area lies over nothing. */
export function liesOver(card: Box, other: Box): boolean {
  if (other.right <= other.left || other.bottom <= other.top) return false;
  if (card.right <= card.left || card.bottom <= card.top) return false;
  return (
    card.left < other.right &&
    other.left < card.right &&
    card.top < other.bottom &&
    other.top < card.bottom
  );
}

/**
 * Keeps the card clear of the hero's controls and of the control that holds
 * focus (WCAG 2.4.11), and clear of the contact form's check and Send and of
 * the making-of slide's controls. While the card would lie over one of them
 * it carries GIVE_WAY_ATTRIBUTE; while it shows, the html element carries
 * CARD_SHOWN_ATTRIBUTE, and the page's scroll padding then reads the room
 * the card takes from the screen's foot (CARD_ROOM_PROPERTY). The padding
 * scrolls a focused control clear wherever the page has room to scroll;
 * where it has none, the card gives way to the control instead. Measured on
 * a resize, as the page or the card changes size and on every move of focus,
 * and on every scroll frame only while there is something to keep clear: a
 * hero, the form's Send row, the slide's controls or a focused control.
 * Returns the teardown, which leaves no attribute, property or listener
 * behind.
 */
export function placeCard(card: HTMLElement): () => void {
  const doc = card.ownerDocument;
  const view = doc.defaultView;
  const html = doc.documentElement;
  if (view === null) return () => undefined;
  const win = view;

  const controls = [...doc.querySelectorAll(KEEP_CLEAR)];
  let frame: number | null = null;
  let watchesScroll = false;

  // What holds focus, when the card could hide it: any element outside the
  // card, a frame's holder (the security check) and a result the form moves
  // focus to among them. The page's main is the one exception: it takes
  // focus from the skip link, spans the screen and shows no ring.
  const focusedControl = (): HTMLElement | null => {
    const active = doc.activeElement;
    if (!(active instanceof win.HTMLElement)) return null;
    if (active === doc.body || active.tagName === "MAIN") return null;
    return card.contains(active) ? null : active;
  };

  const queue = () => {
    if (frame === null) frame = win.requestAnimationFrame(place);
  };

  const watchScroll = (on: boolean) => {
    if (on === watchesScroll) return;
    watchesScroll = on;
    if (on) win.addEventListener("scroll", queue, { passive: true });
    else win.removeEventListener("scroll", queue);
  };

  function place() {
    frame = null;
    const box = card.getBoundingClientRect();
    const focused = focusedControl();
    const keepClear = [
      ...controls,
      ...doc.querySelectorAll(KEEP_CLEAR_OF_SEND),
      ...doc.querySelectorAll(KEEP_CLEAR_OF_SLIDE),
    ];
    watchScroll(keepClear.length > 0 || focused !== null);
    const givesWay =
      (focused !== null && liesOver(box, focused.getBoundingClientRect())) ||
      keepClear.some((element) =>
        liesOver(box, element.getBoundingClientRect()),
      );
    card.toggleAttribute(GIVE_WAY_ATTRIBUTE, givesWay);
    html.toggleAttribute(CARD_SHOWN_ATTRIBUTE, !givesWay);
    const room = Math.max(0, Math.ceil(win.innerHeight - box.top));
    html.style.setProperty(CARD_ROOM_PROPERTY, `${room + RING_ROOM}px`);
  }

  place();
  win.addEventListener("resize", queue);
  // The slide built, or gone with calm; larger text in the card.
  const sizes =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(queue);
  sizes?.observe(doc.body);
  sizes?.observe(card);
  // A frame later, so the browser has scrolled the newly focused control
  // into view before it is measured.
  doc.addEventListener("focusin", queue);
  doc.addEventListener("focusout", queue);
  // The slide's controls move with its row, after the scroll that moved it.
  doc.addEventListener(SLIDE_MOVED, queue);

  return () => {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    sizes?.disconnect();
    win.removeEventListener("resize", queue);
    doc.removeEventListener("focusin", queue);
    doc.removeEventListener("focusout", queue);
    doc.removeEventListener(SLIDE_MOVED, queue);
    watchScroll(false);
    card.removeAttribute(GIVE_WAY_ATTRIBUTE);
    html.removeAttribute(CARD_SHOWN_ATTRIBUTE);
    html.style.removeProperty(CARD_ROOM_PROPERTY);
  };
}

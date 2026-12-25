import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CARD_ROOM_PROPERTY,
  CARD_SHOWN_ATTRIBUTE,
  GIVE_WAY_ATTRIBUTE,
  KEEP_CLEAR,
  KEEP_CLEAR_OF_SEND,
  KEEP_CLEAR_OF_SLIDE,
  liesOver,
  placeCard,
} from "./card-place";
import { SLIDE_MOVED } from "../home/pass-slide";

function box(top: number, bottom: number, left: number, right: number) {
  return { top, bottom, left, right } as DOMRect;
}

/** An element whose box the test sets. */
function boxed<T extends HTMLElement>(element: T, rect: DOMRect) {
  const state = { rect };
  element.getBoundingClientRect = () => state.rect;
  return state;
}

let frames: FrameRequestCallback[];

function runFrames() {
  for (const run of frames.splice(0)) run(0);
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal("innerHeight", 568);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    frames.push(run);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames.length = 0;
  });
});

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute(CARD_SHOWN_ATTRIBUTE);
  document.documentElement.style.removeProperty(CARD_ROOM_PROPERTY);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function hero(...controls: HTMLElement[]) {
  const section = document.createElement("section");
  section.dataset.chapter = "hero";
  section.append(...controls);
  document.body.append(section);
  return section;
}

function makeCard(rect: DOMRect) {
  const card = document.createElement("section");
  document.body.append(card);
  return { card, state: boxed(card, rect) };
}

describe("liesOver", () => {
  it("REQ-NAV-01 two boxes that share area overlap; boxes that only touch, or one with no area, do not", () => {
    const card = box(360, 552, 16, 304);

    expect(liesOver(card, box(500, 544, 200, 300))).toBe(true);
    expect(liesOver(card, box(300, 361, 0, 320))).toBe(true);
    // Touching edges share no area.
    expect(liesOver(card, box(300, 360, 0, 320))).toBe(false);
    expect(liesOver(card, box(400, 444, 304, 320))).toBe(false);
    // A control hidden at this width has no box.
    expect(liesOver(card, box(0, 0, 0, 0))).toBe(false);
    expect(liesOver(box(0, 0, 0, 0), box(0, 44, 0, 44))).toBe(false);
  });
});

describe("placeCard", () => {
  it("REQ-NAV-01 the controls kept clear are every link and button of the hero, and nothing outside it", () => {
    const inside = [
      document.createElement("a"),
      document.createElement("button"),
    ];
    hero(...inside);
    const outside = document.createElement("a");
    document.body.append(outside);

    expect([...document.querySelectorAll(KEEP_CLEAR)]).toEqual(inside);
  });

  it("REQ-NAV-01 at 320 px the card gives way while it lies over See the work or Skip intro, and shows once the page has scrolled them clear", () => {
    const work = document.createElement("a");
    const skip = document.createElement("a");
    hero(work, skip);
    const workBox = boxed(work, box(420, 472, 16, 304));
    const skipBox = boxed(skip, box(500, 544, 200, 304));
    const { card } = makeCard(box(330, 552, 16, 304));
    const html = document.documentElement;

    const stop = placeCard(card);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(false);
    // The footer keeps the card's room all the while, so the page's height
    // never changes with the card: 568 - 330, plus the ring's 8 px.
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("246px");

    // Skip intro alone still under the card.
    workBox.rect = box(250, 302, 16, 304);
    skipBox.rect = box(330, 374, 200, 304);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);

    workBox.rect = box(200, 252, 16, 304);
    skipBox.rect = box(280, 324, 200, 304);
    window.dispatchEvent(new Event("scroll"));
    // Measured once a frame, never in the scroll event itself.
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(true);

    // Back at the top of the page, it gives way again.
    workBox.rect = box(420, 472, 16, 304);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(false);

    stop();
  });

  it("REQ-A11Y-02 WCAG 2.4.11 while the card shows, the page's scroll padding gets the room the card takes from the screen's foot, measured again on a resize", () => {
    const { card, state } = makeCard(box(360, 552, 16, 304));
    const html = document.documentElement;

    const stop = placeCard(card);
    // No hero on this page: shown at once. 568 - 360, plus the ring's 8 px.
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);
    expect(html.getAttribute(CARD_SHOWN_ATTRIBUTE)).toBe("");
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("216px");

    // A wider screen: the card's text takes fewer lines.
    state.rect = box(388.4, 544, 920, 1260);
    window.dispatchEvent(new Event("resize"));
    runFrames();
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("188px");

    stop();
  });

  it("REQ-NAV-01 REQ-FORM-01 REQ-PRIV-01 the card gives way while it would lie over the form's check and Send, and shows wherever it does not, so the notice is seen on /contact too (D-204)", () => {
    vi.stubGlobal("innerWidth", 1280);
    vi.stubGlobal("innerHeight", 800);
    const row = document.createElement("div");
    row.dataset.contactSendRow = "";
    document.body.append(row);
    expect(document.querySelectorAll(KEEP_CLEAR_OF_SEND)).toHaveLength(1);
    // The row under the card at the screen's foot.
    const rowBox = boxed(row, box(724, 776, 660, 1240));
    const { card } = makeCard(box(714, 760, 900, 1240));

    const stop = placeCard(card);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);

    // Scrolled up the screen, clear of the card but still on screen: shown.
    rowBox.rect = box(400, 452, 660, 1240);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    rowBox.rect = box(700, 752, 660, 1240);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    stop();
  });

  it("REQ-FORM-01 REQ-PRIV-01 the card gives way to a Send row drawn anew, as Send another message draws it", () => {
    const { card } = makeCard(box(360, 552, 16, 304));
    const rowAt = (rect: DOMRect) => {
      const row = document.createElement("div");
      row.dataset.contactSendRow = "";
      document.body.append(row);
      return { row, state: boxed(row, rect) };
    };
    const first = rowAt(box(700, 752, 16, 304));

    const stop = placeCard(card);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    // A sent message takes the row away; the empty form brings another.
    first.row.remove();
    window.dispatchEvent(new Event("resize"));
    runFrames();
    const again = rowAt(box(700, 752, 16, 304));
    window.dispatchEvent(new Event("resize"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    again.state.rect = box(490, 542, 16, 304);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    stop();
  });

  it.each(["pass-previous", "pass-next", "pass-hint"])(
    "REQ-PRIV-01 REQ-NAV-01 the card gives way to the making-of slide's %s, found though the slide is built after the card shows",
    (part) => {
      // The home page always has a hero, which keeps the scroll watched.
      const work = document.createElement("a");
      hero(work);
      boxed(work, box(-600, -548, 16, 304));
      const { card } = makeCard(box(360, 552, 16, 304));

      const stop = placeCard(card);
      expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

      const controls = document.createElement("div");
      controls.dataset.part = part;
      document.body.append(controls);
      expect(document.querySelectorAll(KEEP_CLEAR_OF_SLIDE)).toHaveLength(1);
      const controlsBox = boxed(controls, box(500, 544, 40, 280));
      window.dispatchEvent(new Event("scroll"));
      runFrames();
      expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);

      // The slide has scrolled up the screen, clear of the card.
      controlsBox.rect = box(280, 324, 40, 280);
      window.dispatchEvent(new Event("scroll"));
      runFrames();
      expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

      // The slide's cards rise into place on the frame after a jump to it,
      // with no further scroll.
      controlsBox.rect = box(500, 544, 40, 280);
      controls.dispatchEvent(new Event(SLIDE_MOVED, { bubbles: true }));
      runFrames();
      expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
      stop();
      controlsBox.rect = box(280, 324, 40, 280);
      controls.dispatchEvent(new Event(SLIDE_MOVED, { bubbles: true }));
      expect(frames).toHaveLength(0);
    },
  );

  it("REQ-PRIV-01 the card is placed again as the page or the card itself changes size, and no longer after the teardown", () => {
    const observed = new Set<Element>();
    let resized: () => void = () => undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe(element: Element) {
          observed.add(element);
        }
        disconnect() {
          observed.clear();
        }
      },
    );
    const { card, state } = makeCard(box(506, 552, 16, 304));
    const html = document.documentElement;

    const stop = placeCard(card);
    expect([...observed]).toEqual([document.body, card]);
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("70px");
    // Wider text spacing, set while the page is open, wraps the pill.
    state.rect = box(466, 552, 16, 304);
    resized();
    runFrames();
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("110px");
    stop();
    expect(observed.size).toBe(0);
  });

  it("REQ-PERF-07 a page with nothing to keep clear is never measured on scroll", () => {
    const { card } = makeCard(box(360, 552, 16, 304));
    const measure = vi.spyOn(card, "getBoundingClientRect");

    const stop = placeCard(card);
    measure.mockClear();
    window.dispatchEvent(new Event("scroll"));
    runFrames();

    expect(measure).not.toHaveBeenCalled();
    stop();
  });

  it("REQ-A11Y-02 WCAG 2.4.11 the card gives way while the control that holds focus lies under it, and shows again once focus moves on", () => {
    // The footer's last link at the page's end, where no scroll padding can
    // bring it clear of the card.
    const last = document.createElement("a");
    last.href = "/privacy";
    const clear = document.createElement("button");
    document.body.append(last, clear);
    boxed(last, box(500, 544, 200, 300));
    boxed(clear, box(100, 144, 16, 116));
    const { card } = makeCard(box(360, 552, 16, 304));
    const html = document.documentElement;

    const stop = placeCard(card);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    last.focus();
    // Measured a frame later, once the browser has scrolled to the control.
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(false);

    clear.focus();
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(true);

    // Focus that leaves the page's controls altogether brings the card back.
    last.focus();
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    last.blur();
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    stop();
  });

  it("REQ-A11Y-02 the card stays for the page's main and for its own buttons, and gives way to a focused holder that is no Tab stop", () => {
    // The page's main takes focus from the skip link and spans the screen.
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    boxed(main, box(0, 2000, 0, 320));
    // The security check's holder while focus is inside its frame, and the
    // form's result, which takes focus by script.
    const holder = document.createElement("div");
    holder.tabIndex = -1;
    main.append(holder);
    boxed(holder, box(480, 545, 16, 304));
    const { card } = makeCard(box(360, 552, 16, 304));
    const keep = document.createElement("button");
    card.append(keep);
    boxed(keep, box(480, 524, 36, 100));

    const stop = placeCard(card);
    main.focus();
    runFrames();
    expect(document.activeElement).toBe(main);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    keep.focus();
    runFrames();
    expect(document.activeElement).toBe(keep);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    holder.focus();
    runFrames();
    expect(document.activeElement).toBe(holder);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);

    stop();
  });

  it("REQ-A11Y-02 REQ-PERF-07 a focused control is followed while the page scrolls, and only while it holds focus", () => {
    const link = document.createElement("a");
    link.href = "/work";
    document.body.append(link);
    const linkBox = boxed(link, box(700, 744, 16, 116));
    const { card } = makeCard(box(360, 552, 16, 304));

    const stop = placeCard(card);
    link.focus();
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    // A glide carries the focused link under the card.
    linkBox.rect = box(500, 544, 16, 116);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);

    // And on, clear of it.
    linkBox.rect = box(200, 244, 16, 116);
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);

    // With nothing focused, a page with no hero is not measured on scroll.
    link.blur();
    runFrames();
    const measure = vi.spyOn(card, "getBoundingClientRect");
    window.dispatchEvent(new Event("scroll"));
    runFrames();
    expect(measure).not.toHaveBeenCalled();

    stop();
  });

  it("REQ-ENG-07 teardown leaves no attribute, property, listener or frame behind", () => {
    const skip = document.createElement("a");
    hero(skip);
    boxed(skip, box(0, 44, 0, 100));
    const focused = document.createElement("button");
    document.body.append(focused);
    boxed(focused, box(100, 144, 16, 116));
    const { card } = makeCard(box(360, 552, 16, 304));
    const html = document.documentElement;
    const measure = vi.spyOn(card, "getBoundingClientRect");

    const stop = placeCard(card);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(true);
    focused.focus();
    runFrames();
    window.dispatchEvent(new Event("scroll"));
    stop();

    expect(frames).toEqual([]);
    expect(card.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(false);
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("");
    measure.mockClear();
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    focused.blur();
    focused.focus();
    runFrames();
    expect(measure).not.toHaveBeenCalled();
  });
});

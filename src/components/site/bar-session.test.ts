import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type BarPart, mayHold, placeWords, travel } from "./bar-place";
import { type BarPlaceShown, type BarSession, startBar } from "./bar-session";

const part = (
  id: string,
  top: number,
  name = id,
  number: string | null = null,
): BarPart => ({ id, top, name, number });

describe("the place the bar names", () => {
  const chapters = [
    part("field", -900, "Field", "01"),
    part("work", 200, "Work", "02"),
    part("about", 1500, "About", "04"),
  ];

  it("REQ-NAV-07 a home chapter by its number and name, once its top passes the reading line", () => {
    expect(placeWords("Intro", chapters, 800, false)).toEqual({
      lead: { kind: "number", text: "02" },
      name: "Work",
    });
  });

  it("REQ-NAV-07 above the first part the page alone, at the page's end the last part", () => {
    const below = [part("work", 700, "Work", "02")];
    expect(placeWords("Intro", below, 800, false)).toEqual({
      lead: null,
      name: "Intro",
    });
    expect(placeWords("Intro", chapters, 800, true)?.name).toBe("About");
  });

  it("REQ-NAV-07 a study's part after the study's name, and a part named as its page once", () => {
    const parts = [part("approach", 0, "Approach")];
    expect(placeWords("Coup Online study", parts, 800, false)).toEqual({
      lead: { kind: "page", text: "Coup Online study" },
      name: "Approach",
    });
    expect(placeWords("Approach", parts, 800, false)?.lead).toBeNull();
    expect(placeWords(null, parts, 800, false)?.lead).toBeNull();
  });

  it("REQ-NAV-07 a page with no name and no part says nothing", () => {
    expect(placeWords(null, [], 800, false)).toBeNull();
  });
});

describe("when the bar comes and goes", () => {
  const go = (from: number, to: number, isAway = false) =>
    travel({ y: from, isAway }, to, 5000, 100);

  it("REQ-NAV-07 it leaves on the way down and is back on the first scroll up", () => {
    expect(go(400, 450)).toEqual({ y: 450, isAway: true });
    expect(go(450, 440, true)).toEqual({ y: 440, isAway: false });
  });

  it("REQ-NAV-07 at the page's top it is always there", () => {
    expect(go(0, 100)).toEqual({ y: 100, isAway: false });
    expect(go(0, 101).isAway).toBe(true);
  });

  it("REQ-NAV-07 a slow scroll adds up, and a tremor turns nothing", () => {
    let at = { y: 400, isAway: false };
    for (const y of [402, 403, 404]) at = travel(at, y, 5000, 100);
    expect(at).toEqual({ y: 400, isAway: false });
    expect(travel(at, 405, 5000, 100).isAway).toBe(true);
  });

  it("REQ-NAV-07 Safari's bounce at the page's end does not bring it back", () => {
    let at = { y: 4900, isAway: true };
    for (const y of [5000, 5080, 5040, 5000]) at = travel(at, y, 5000, 100);
    expect(at.isAway).toBe(true);
  });
});

describe("where the bar may hold", () => {
  it("REQ-NAV-07 REQ-A11Y-01 in one row and at most a quarter of the screen's height, never wrapped", () => {
    expect(mayHold(false, 56, 812)).toBe(true);
    expect(mayHold(false, 48, 256)).toBe(true);
    expect(mayHold(false, 160, 640)).toBe(true);
    expect(mayHold(false, 161, 640)).toBe(false);
    expect(mayHold(true, 56, 812)).toBe(false);
  });
});

describe("the bar's session", () => {
  let bar: HTMLElement;
  let shown: BarPlaceShown[];
  let session: BarSession;
  let tops: Record<string, number>;
  const frames: FrameRequestCallback[] = [];

  const to = (scrollY: number) => {
    Object.assign(window, { scrollY });
    window.dispatchEvent(new Event("scroll"));
    for (const frame of frames.splice(0)) frame(0);
  };

  beforeEach(() => {
    document.documentElement.style.setProperty("--bar-cut", "20px");
    document.body.innerHTML = `<header style="top: -20px"></header>
      <main><div data-bar-page="Intro"></div>
        <section id="work" data-rail-part="Work" data-bar-number="02"></section>
      </main>`;
    tops = { work: 2000 };
    shown = [];
    Object.assign(window, { scrollY: 0, innerHeight: 800 });
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) =>
      frames.push(frame),
    );
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
      frames.length = 0;
    });
    const root = document.documentElement;
    vi.spyOn(root, "scrollHeight", "get").mockReturnValue(6000);
    vi.spyOn(root, "clientHeight", "get").mockReturnValue(800);
    bar = document.querySelector("header")!;
    vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(100);
    vi.spyOn(
      document.querySelector("#work")!,
      "getBoundingClientRect",
    ).mockImplementation(
      () => ({ top: tops.work! - window.scrollY }) as DOMRect,
    );
    session = startBar(bar, (next) => shown.push(next));
    to(0);
  });

  afterEach(() => {
    session.stop();
    vi.restoreAllMocks();
    frames.length = 0;
    Object.assign(window, { scrollY: 0 });
    document.body.replaceChildren();
    document.documentElement.removeAttribute("style");
  });

  it("REQ-NAV-07 holds the bar from its start, with its ground only once the page has moved under it", () => {
    expect(bar.hasAttribute("data-live")).toBe(true);
    expect(bar.hasAttribute("data-stuck")).toBe(false);
    to(20);
    expect(bar.hasAttribute("data-stuck")).toBe(false);
    to(22);
    expect(bar.hasAttribute("data-stuck")).toBe(true);
    expect(bar.hasAttribute("data-away")).toBe(false);
  });

  it("REQ-NAV-07 REQ-A11Y-01 where it would take too much of the screen it stays in the page, and holds again once there is room", () => {
    const height = vi.spyOn(document.documentElement, "clientHeight", "get");
    to(3000);
    expect(bar.hasAttribute("data-away")).toBe(true);
    // 60 of the bar's 100 px show, its padding past each edge being 20.
    height.mockReturnValue(239);
    window.dispatchEvent(new Event("resize"));
    to(3000);
    expect(bar.getAttributeNames()).toEqual(["style"]);
    to(2000);
    expect(bar.getAttributeNames()).toEqual(["style"]);

    height.mockReturnValue(240);
    window.dispatchEvent(new Event("resize"));
    to(1900);
    expect(bar.hasAttribute("data-live")).toBe(true);
    expect(bar.hasAttribute("data-stuck")).toBe(true);
  });

  it("REQ-NAV-07 names each part as it is reached, from the side the page moves from", () => {
    to(1900);
    to(1950);
    to(200);
    expect(shown.map(({ words, from }) => [words?.name, from])).toEqual([
      ["Intro", "below"],
      ["Work", "below"],
      ["Intro", "above"],
    ]);
  });

  it("REQ-NAV-07 a new page brings the bar back where it opens", () => {
    to(3000);
    expect(bar.hasAttribute("data-away")).toBe(true);
    session.arrive();
    to(3000);
    expect(bar.hasAttribute("data-away")).toBe(false);
  });

  it("REQ-SCR-02 it listens to the scroll passively, and to no wheel, touch or key", () => {
    const listen = vi.spyOn(window, "addEventListener");
    const other = startBar(bar, () => undefined);
    const heard = listen.mock.calls.map(([type, , options]) => [type, options]);
    expect(heard).toEqual([
      ["scroll", { passive: true }],
      ["resize", undefined],
    ]);
    other.stop();
  });

  it("REQ-SCR-04 stopped, it leaves the bar as the page has it and hears nothing more", () => {
    to(3000);
    session.stop();
    expect(bar.getAttributeNames()).toEqual(["style"]);
    to(100);
    expect(bar.getAttributeNames()).toEqual(["style"]);
  });
});

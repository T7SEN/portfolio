import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { consentCopy } from "@/content/consent";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import { AnalyticsControl } from "./analytics-control";
import { AnalyticsIsland } from "./analytics-island";
import {
  CARD_ROOM_PROPERTY,
  CARD_SHOWN_ATTRIBUTE,
  GIVE_WAY_ATTRIBUTE,
} from "./card-place";
import { ConsentCard } from "./consent-card";

type Snapshot = {
  analytics: "on" | "off";
  reason: null | "chosen" | "dnt" | "storage";
  cardSeen: boolean;
};

const FRESH: Snapshot = { analytics: "on", reason: null, cardSeen: false };
const OPTED_OUT: Snapshot = {
  analytics: "off",
  reason: "chosen",
  cardSeen: true,
};

// A stand-in for the consent store with the real one's shape and rules: an
// opt-out or an opt-in also answers the card.
const fakes = vi.hoisted(() => {
  type Snap = {
    analytics: "on" | "off";
    reason: null | "chosen" | "dnt" | "storage";
    cardSeen: boolean;
  };
  let value: Snap = { analytics: "on", reason: null, cardSeen: false };
  const listeners = new Set<() => void>();
  const set = (next: Snap) => {
    value = next;
    for (const listener of [...listeners]) listener();
  };
  const first = { run: null as (() => void) | null, cancel: vi.fn() };
  const stopEvents = vi.fn();
  return {
    route: { pathname: "/work" as string | null },
    listeners,
    set,
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    optOut: vi.fn(() =>
      set({ analytics: "off", reason: "chosen", cardSeen: true }),
    ),
    optIn: vi.fn(() => set({ analytics: "on", reason: null, cardSeen: true })),
    dismissCard: vi.fn(() => set({ ...value, cardSeen: true })),
    first,
    start: vi.fn(async () => ({ capture: () => undefined })),
    stop: vi.fn(),
    dispose: vi.fn(),
    stopEvents,
    startEvents: vi.fn(() => stopEvents),
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => fakes.route.pathname,
}));

vi.mock("@/lib/analytics/consent-store", () => ({
  consentStore: {
    subscribe: fakes.subscribe,
    getSnapshot: fakes.get,
    getServerSnapshot: () => ({
      analytics: "on",
      reason: null,
      cardSeen: true,
    }),
    optOut: fakes.optOut,
    optIn: fakes.optIn,
    dismissCard: fakes.dismissCard,
  },
}));

vi.mock("@/lib/analytics/load-analytics", () => ({
  startAnalytics: fakes.start,
  stopAnalytics: fakes.stop,
  disposeAnalytics: fakes.dispose,
}));

vi.mock("@/lib/analytics/engine-events", () => ({
  startEngineEvents: fakes.startEvents,
}));

vi.mock("@/components/engine/after-first-content", () => ({
  afterFirstContent: (run: () => void) => {
    fakes.first.run = run;
    return fakes.first.cancel;
  },
}));

let host: HTMLDivElement;
let root: Root;

async function mount(element: ReactElement) {
  await act(async () => {
    root.render(element);
  });
}

/** The cover's mark on the html element, heard a microtask later. */
async function setCover(value: "up" | "done" | null) {
  await act(async () => {
    if (value === null) document.documentElement.removeAttribute("data-loader");
    else document.documentElement.setAttribute("data-loader", value);
    await Promise.resolve();
  });
}

async function setConsent(next: Snapshot) {
  await act(async () => {
    fakes.set(next);
  });
}

async function click(element: Element | null) {
  if (element === null) throw new Error("nothing to press");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function card() {
  return document.querySelector<HTMLElement>('[data-part="consent-card"]');
}

function statusWords() {
  return document.querySelector('[data-part="consent-status"]')?.textContent;
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

function box(top: number, bottom: number, left = 0, right = 320) {
  return { top, bottom, left, right } as DOMRect;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fakes.route.pathname = "/work";
  fakes.set({ ...FRESH });
  fakes.first.run = null;
  for (const fake of [
    fakes.optOut,
    fakes.optIn,
    fakes.dismissCard,
    fakes.first.cancel,
    fakes.start,
    fakes.stop,
    fakes.dispose,
    fakes.stopEvents,
    fakes.startEvents,
  ]) {
    fake.mockClear();
  }
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  document.documentElement.removeAttribute("data-loader");
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ConsentCard", () => {
  it("REQ-PRIV-01 REQ-CNT-01 the static HTML holds no card, only the empty status region", () => {
    const html = renderToStaticMarkup(<ConsentCard />);
    const page = document.createElement("div");
    page.innerHTML = html;

    expect(page.querySelector('[data-part="consent-card"]')).toBeNull();
    const status = page.querySelector('[role="status"]');
    expect(status?.textContent).toBe("");
    expect(classesOf(status)).toContain("sr-only");
  });

  it("REQ-PRIV-01 REQ-A11Y-02 once the browser's state is read it is a small pill, a region named Analytics notice, with Analytics on, the Privacy link, Turn off and a close", async () => {
    await mount(<ConsentCard />);
    const region = card();

    expect(region?.tagName).toBe("SECTION");
    expect(region?.getAttribute("aria-label")).toBe(consentCopy.card.name);
    expect(region?.getAttribute("role")).toBeNull();
    expect(region?.textContent).toContain(consentCopy.card.label);
    // Half the one line's 46 px, so it is a pill there and two rounded lines
    // where larger text or wider spacing wraps it.
    expect(classesOf(region)).toEqual(
      expect.arrayContaining(["rounded-[1.4375rem]", "flex-wrap"]),
    );
    const buttons = [...(region?.querySelectorAll("button") ?? [])];
    expect(
      buttons.map(
        (button) => button.getAttribute("aria-label") ?? button.textContent,
      ),
    ).toEqual(["Turn off", "Close"]);
    for (const button of buttons) {
      expect(button.type).toBe("button");
      // 36 px, above WCAG 2.5.8's 24 px, so the pill stays one slim line.
      expect(classesOf(button)).toContain("min-h-9");
    }
    expect(classesOf(buttons[1])).toContain("min-w-9");
    const link = region?.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/privacy");
    expect(link?.textContent).toContain("Privacy");
    expect(classesOf(link)).toContain("min-h-9");
    // Not a heading: the page's outline starts at its own h1.
    expect(region?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
  });

  it("REQ-PERF-03 REQ-NAV-03 it is fixed at the bottom end, so it shifts nothing, above the page and below the menu, the palette and the loader's cover", async () => {
    await mount(<ConsentCard />);
    const classes = classesOf(card());

    expect(classes).toEqual(
      expect.arrayContaining(["fixed", "bottom-4", "end-4", "z-50"]),
    );
    // The menu and the palette are z-60, the cover z-100.
    expect(classes.filter((name) => /^z-/.test(name))).toEqual(["z-50"]);
    // From 640 px it leaves the start side free and is as wide as its words.
    expect(classes).toContain("sm:start-auto");
    expect(classes.some((name) => name.startsWith("sm:w-"))).toBe(false);
    // It only fades in, so calm mode and reduced motion have nothing to
    // stop. Opacity alone: a transition of visibility would keep a card that
    // gives way in reach of Tab and of a press for as long as it ran.
    expect(classes).toContain("transition-opacity");
    expect(classes.filter((name) => /^transition/.test(name))).toEqual([
      "transition-opacity",
    ]);
    expect(classes.some((name) => /translate|scale|animate/.test(name))).toBe(
      false,
    );
  });

  it("REQ-A11Y-02 it never takes focus and never holds it: no dialog, no tabindex, and its buttons are ordinary Tab stops", async () => {
    const before = document.createElement("button");
    document.body.prepend(before);
    before.focus();
    await mount(<ConsentCard />);

    expect(card()).not.toBeNull();
    expect(document.activeElement).toBe(before);
    expect(card()?.closest('[role="dialog"], [aria-modal]')).toBeNull();
    expect(card()?.querySelector("[tabindex], [autofocus]")).toBeNull();
    expect(card()?.hasAttribute("tabindex")).toBe(false);
    expect(card()?.hasAttribute("inert")).toBe(false);
  });

  it("REQ-LOAD-01 REQ-PRIV-01 it never shows while the loader's cover is up, appears once the cover has lifted, and goes if a cover comes up again", async () => {
    document.documentElement.setAttribute("data-loader", "up");
    await mount(<ConsentCard />);
    expect(card()).toBeNull();

    await setCover("done");
    expect(card()).not.toBeNull();

    await setCover("up");
    expect(card()).toBeNull();

    await setCover("done");
    expect(card()).not.toBeNull();
    expect(fakes.dismissCard).not.toHaveBeenCalled();
  });

  it.each([
    ["answered before", { ...FRESH, cardSeen: true }],
    ["opted out", OPTED_OUT],
    [
      "under a do not track signal",
      { analytics: "off", reason: "dnt", cardSeen: true },
    ],
    [
      "with storage blocked",
      { analytics: "off", reason: "storage", cardSeen: true },
    ],
    // Off always wins, whatever the card's own record says.
    ["off with the card unseen", { ...OPTED_OUT, cardSeen: false }],
  ] as const)("REQ-PRIV-01 no card shows when %s", async (_name, snapshot) => {
    fakes.set({ ...snapshot });
    await mount(<ConsentCard />);

    expect(card()).toBeNull();
    expect(statusWords()).toBe("");
  });

  it("REQ-PRIV-01 Close closes the card and leaves analytics on, with nothing said", async () => {
    await mount(<ConsentCard />);
    await click(card()?.querySelector('[data-part="consent-keep"]') ?? null);

    expect(fakes.dismissCard).toHaveBeenCalledTimes(1);
    expect(fakes.optOut).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    expect(statusWords()).toBe("");
  });

  it("REQ-PRIV-01 REQ-A11Y-02 Turn off opts out, closes the card and says so in a polite status that was in the page from the start", async () => {
    await mount(<ConsentCard />);
    const status = document.querySelector('[data-part="consent-status"]');
    expect(status?.getAttribute("role")).toBe("status");
    expect(status?.getAttribute("aria-live")).toBeNull();

    await click(
      card()?.querySelector('[data-part="consent-turn-off"]') ?? null,
    );

    expect(fakes.optOut).toHaveBeenCalledTimes(1);
    expect(fakes.dismissCard).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    // The same node, so the words arrive in a region already known.
    expect(document.querySelector('[data-part="consent-status"]')).toBe(status);
    expect(status?.textContent).toBe("Analytics off");
  });

  it("REQ-PRIV-01 an opt-out that could not be kept says the reason it is off, never a plain off", async () => {
    fakes.optOut.mockImplementationOnce(() =>
      fakes.set({ analytics: "off", reason: "storage", cardSeen: true }),
    );
    await mount(<ConsentCard />);
    await click(
      card()?.querySelector('[data-part="consent-turn-off"]') ?? null,
    );

    expect(statusWords()).toBe(consentCopy.footer.storage.status);
  });

  it("REQ-PRIV-01 a choice made in another tab closes the card here, with nothing said", async () => {
    await mount(<ConsentCard />);
    expect(card()).not.toBeNull();

    await setConsent(OPTED_OUT);

    expect(card()).toBeNull();
    expect(statusWords()).toBe("");
  });

  it("REQ-NAV-01 REQ-A11Y-02 over a control of the hero it gives way, unseen and unreachable; clear of them it shows and tells the page how much room it takes", async () => {
    const hero = document.createElement("section");
    hero.dataset.chapter = "hero";
    const skip = document.createElement("a");
    skip.href = "#work";
    hero.append(skip);
    document.body.prepend(hero);
    let skipBox = box(500, 544);
    skip.getBoundingClientRect = () => skipBox;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.part === "consent-card"
          ? box(360, 552, 16, 304)
          : box(0, 0, 0, 0);
      },
    );
    vi.stubGlobal("innerHeight", 568);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      run(0);
      return 1;
    });
    fakes.route.pathname = "/";
    await mount(<ConsentCard />);
    const html = document.documentElement;

    expect(card()?.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(true);
    expect(classesOf(card())).toEqual(
      expect.arrayContaining([
        "data-give-way:invisible",
        "data-give-way:opacity-0",
      ]),
    );
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(false);

    // The page scrolls Skip intro above the card.
    skipBox = box(200, 244);
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
    });

    expect(card()?.hasAttribute(GIVE_WAY_ATTRIBUTE)).toBe(false);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(true);
    // 568 - 360, and 8 px for the focus ring.
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("216px");

    // Answered: nothing of it is left on the page.
    await click(card()?.querySelector('[data-part="consent-keep"]') ?? null);
    expect(html.hasAttribute(CARD_SHOWN_ATTRIBUTE)).toBe(false);
    expect(html.style.getPropertyValue(CARD_ROOM_PROPERTY)).toBe("");
  });

  it("REQ-I18N-01 uses no physical left or right utility", async () => {
    await mount(<ConsentCard />);
    const classes = [...document.querySelectorAll("[class]")]
      .map((node) => node.getAttribute("class") ?? "")
      .join(" ");

    expect(findPhysicalClasses(classes)).toEqual([]);
  });
});

describe("AnalyticsControl", () => {
  function control() {
    return document.querySelector<HTMLElement>(
      '[data-part="analytics-control"]',
    );
  }

  it("REQ-PRIV-06 REQ-A11Y-02 the static HTML holds a switch that says Analytics on, hidden with scripts off", () => {
    const page = document.createElement("div");
    page.innerHTML = renderToStaticMarkup(<AnalyticsControl />);
    const button = page.querySelector("button");

    expect(button?.getAttribute("role")).toBe("switch");
    expect(button?.getAttribute("aria-checked")).toBe("true");
    expect(button?.textContent).toBe("Analytics on");
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["noscript:hidden", "min-h-11", "min-w-11"]),
    );
  });

  it("REQ-PRIV-06 a press turns analytics off, the switch says so, and a second press turns them on again", async () => {
    fakes.set({ ...FRESH, cardSeen: true });
    await mount(<AnalyticsControl />);
    const describedBy = control()?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe(
      "Turn analytics off",
    );

    await click(control());
    expect(fakes.optOut).toHaveBeenCalledTimes(1);
    expect(control()?.getAttribute("aria-checked")).toBe("false");
    expect(control()?.textContent).toBe("Analytics off");
    expect(control()?.dataset.state).toBe("chosen");
    expect(document.getElementById(describedBy)?.textContent).toBe(
      "Turn analytics on",
    );

    await click(control());
    expect(fakes.optIn).toHaveBeenCalledTimes(1);
    expect(control()?.getAttribute("aria-checked")).toBe("true");
    expect(control()?.textContent).toBe("Analytics on");
  });

  it("REQ-PRIV-06 it follows a choice made in the card, the palette or another tab", async () => {
    await mount(<AnalyticsControl />);
    expect(control()?.textContent).toBe("Analytics on");

    await setConsent(OPTED_OUT);

    expect(control()?.textContent).toBe("Analytics off");
    expect(control()?.getAttribute("aria-checked")).toBe("false");
  });

  it.each([
    ["dnt", consentCopy.footer.dnt.status],
    ["storage", consentCopy.footer.storage.status],
  ] as const)(
    "REQ-PRIV-06 rule A11 with analytics off by %s it is a plain line saying why, never a control that could change nothing",
    async (reason, words) => {
      fakes.set({ analytics: "off", reason, cardSeen: true });
      await mount(<AnalyticsControl />);

      expect(control()?.tagName).toBe("P");
      expect(control()?.textContent).toBe(words);
      expect(host.querySelector("button, [role='switch']")).toBeNull();
      expect(classesOf(control())).toContain("noscript:hidden");
    },
  );

  it("REQ-I18N-01 uses no physical left or right utility", async () => {
    await mount(<AnalyticsControl />);
    expect(findPhysicalClasses(control()?.getAttribute("class") ?? "")).toEqual(
      [],
    );
  });
});

describe("AnalyticsIsland", () => {
  /** First content is on screen. */
  async function firstContent() {
    await act(async () => {
      fakes.first.run?.();
    });
  }

  it("REQ-PRIV-02 REQ-PERF-01 where the loader's cover is up at first content, the library waits until it lifts, so it never shares the engine's download (D-199)", async () => {
    document.documentElement.setAttribute("data-loader", "up");
    try {
      await mount(<AnalyticsIsland />);
      await firstContent();
      expect(fakes.start).not.toHaveBeenCalled();

      await act(async () => {
        document.documentElement.setAttribute("data-loader", "off");
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(fakes.start).toHaveBeenCalledTimes(1);
    } finally {
      document.documentElement.removeAttribute("data-loader");
    }
  });

  it("REQ-PRIV-02 it renders nothing and asks for the library only after first content, once", async () => {
    await mount(<AnalyticsIsland />);

    expect(host.innerHTML).toBe("");
    expect(fakes.start).not.toHaveBeenCalled();
    expect(fakes.startEvents).toHaveBeenCalledTimes(1);

    await firstContent();
    expect(fakes.start).toHaveBeenCalledTimes(1);
    expect(fakes.stop).not.toHaveBeenCalled();
  });

  it.each([
    ["the visitor's choice", "chosen"],
    ["a do not track signal", "dnt"],
    ["blocked storage", "storage"],
  ] as const)(
    "REQ-PRIV-01 with analytics off by %s the library is never asked for",
    async (_name, reason) => {
      fakes.set({ analytics: "off", reason, cardSeen: true });
      await mount(<AnalyticsIsland />);
      await firstContent();

      expect(fakes.start).not.toHaveBeenCalled();
    },
  );

  it("REQ-PRIV-01 an opt-out stops analytics at once, from this tab or another, and nothing starts them again", async () => {
    await mount(<AnalyticsIsland />);
    await firstContent();
    expect(fakes.start).toHaveBeenCalledTimes(1);

    // The store reports both the same way: a press here, or the storage
    // event of another tab.
    await setConsent(OPTED_OUT);

    expect(fakes.stop).toHaveBeenCalledTimes(1);
    expect(fakes.start).toHaveBeenCalledTimes(1);

    // The card closing in another tab changes nothing about analytics.
    await setConsent({ ...OPTED_OUT, cardSeen: false });
    expect(fakes.stop).toHaveBeenCalledTimes(1);
  });

  it("REQ-PRIV-01 REQ-PRIV-02 an opt-out before first content means the library is never asked for", async () => {
    await mount(<AnalyticsIsland />);
    await setConsent(OPTED_OUT);
    expect(fakes.stop).toHaveBeenCalledTimes(1);

    await firstContent();

    expect(fakes.start).not.toHaveBeenCalled();
  });

  it("REQ-PRIV-06 REQ-PRIV-02 an opt-in starts analytics, though never before first content", async () => {
    fakes.set(OPTED_OUT);
    await mount(<AnalyticsIsland />);

    await setConsent({ ...FRESH, cardSeen: true });
    expect(fakes.start).not.toHaveBeenCalled();

    await firstContent();
    expect(fakes.start).toHaveBeenCalledTimes(1);

    await setConsent(OPTED_OUT);
    await setConsent({ ...FRESH, cardSeen: true });
    expect(fakes.stop).toHaveBeenCalledTimes(1);
    expect(fakes.start).toHaveBeenCalledTimes(2);
  });

  it("REQ-PRIV-01 teardown: the wait for first content is cancelled, the store and the engine's events are let go, and what waited is forgotten", async () => {
    await mount(<AnalyticsIsland />);
    expect(fakes.listeners.size).toBe(1);

    await act(async () => {
      root.render(null);
    });

    expect(fakes.first.cancel).toHaveBeenCalledTimes(1);
    expect(fakes.stopEvents).toHaveBeenCalledTimes(1);
    expect(fakes.dispose).toHaveBeenCalledTimes(1);
    expect(fakes.listeners.size).toBe(0);
  });
});

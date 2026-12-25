import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { REVEAL_WAITING } from "@/components/motion/reveal-marks";
import { getStudy, studies } from "@/content";
import type { FullStudy } from "@/content/types";
import type { CalmSnapshot } from "@/lib/calm-store";

import { CountUp } from "./count-up";
import {
  COUNT_MS,
  countAt,
  formatWhole,
  startCountUp,
  type CountUpOptions,
} from "./count-up-session";
import { StudyResults } from "./study-results";

const mocks = vi.hoisted(() => ({ scheduled: [] as Array<() => void> }));

vi.mock("@/components/engine/after-first-content", () => ({
  afterFirstContent: (run: () => void) => {
    mocks.scheduled.push(run);
    return () => undefined;
  },
}));

const SCREEN = 800;

// Every count started here, stopped after each test.
const stops: Array<() => void> = [];

function start(...args: Parameters<typeof startCountUp>) {
  const stop = startCountUp(...args);
  stops.push(stop);
  return stop;
}

function render(markup: string) {
  const host = document.createElement("div");
  host.innerHTML = markup;
  return host;
}

/** What a screen reader reads: every text outside aria-hidden parts. */
function spokenText(element: Element): string {
  return [...element.childNodes]
    .map((node) => {
      if (node instanceof Text) return node.data;
      if (node instanceof Element) {
        return node.getAttribute("aria-hidden") === "true"
          ? ""
          : spokenText(node);
      }
      return "";
    })
    .join("");
}

function full(slug: "making-of" | "coup-online" | "archelab"): FullStudy {
  const study = getStudy(slug);
  if (study?.kind !== "full") throw new Error(`${slug} is not a full study`);
  return study;
}

function calmOf(initial: boolean) {
  let snapshot: CalmSnapshot = {
    calm: initial,
    system: false,
    chosen: initial,
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(calm: boolean) {
      snapshot = { calm, system: false, chosen: calm };
      for (const listener of listeners) listener();
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

type FakeEntry = {
  isIntersecting: boolean;
  intersectionRatio: number;
  boundingClientRect: { top: number; bottom: number };
};

/**
 * A page with one counting number on it: its place is moved by hand, and the
 * fake observers report it as the browser does, each once when it starts to
 * watch and then only when the box comes into its view, leaves it or crosses
 * a threshold.
 */
function createPage(top: number, height = 40) {
  const host = render(renderToStaticMarkup(<CountUp value={6713} />));
  document.body.append(host);
  const digits = host.querySelector<HTMLElement>('[data-part="digits"]');
  if (digits === null) throw new Error("no digits");
  let place = { top, bottom: top + height };
  digits.getBoundingClientRect = () => place as DOMRect;

  const observers: Array<{
    init: IntersectionObserverInit;
    callback: IntersectionObserverCallback;
    isConnected: boolean;
    last: string | null;
  }> = [];
  let clock = 0;
  const frames = new Map<number, () => void>();
  let nextFrame = 1;

  function entryFor(init: IntersectionObserverInit): FakeEntry {
    const [above = "0px", , below = "0px"] = (init.rootMargin ?? "").split(" ");
    const top = -Number.parseFloat(above) || 0;
    const bottom = below === "100%" ? SCREEN * 2 : SCREEN;
    const visible = Math.max(
      Math.min(place.bottom, bottom) - Math.max(place.top, top),
      0,
    );
    return {
      isIntersecting: visible > 0,
      intersectionRatio: visible / height,
      boundingClientRect: place,
    };
  }

  function report() {
    for (const observer of observers) {
      if (!observer.isConnected) continue;
      const entry = entryFor(observer.init);
      const passed = [observer.init.threshold ?? 0]
        .flat()
        .filter((threshold) => entry.intersectionRatio >= threshold).length;
      const next = `${entry.isIntersecting} ${passed}`;
      if (next === observer.last) continue;
      observer.last = next;
      observer.callback(
        [entry as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    }
  }

  const options: CountUpOptions = {
    view: { innerHeight: SCREEN },
    createObserver: (callback, init) => {
      const observer: (typeof observers)[number] = {
        init,
        callback,
        isConnected: true,
        last: null,
      };
      observers.push(observer);
      return {
        observe: () => report(),
        disconnect: () => {
          observer.isConnected = false;
        },
      };
    },
    now: () => clock,
    requestFrame: (run) => {
      const handle = nextFrame++;
      frames.set(handle, run);
      return handle;
    },
    cancelFrame: (handle) => frames.delete(handle),
  };

  return {
    host,
    digits,
    options,
    observers,
    moveTo(nextTop: number) {
      place = { top: nextTop, bottom: nextTop + height };
      report();
    },
    /** Moves the clock on and draws the frames waiting for it. */
    advance(ms: number) {
      clock += ms;
      const due = [...frames.values()];
      frames.clear();
      for (const run of due) run();
    },
    get waitingFrames() {
      return frames.size;
    },
  };
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
  mocks.scheduled.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the count up's numbers", () => {
  it("REQ-MOT-06 writes a whole number with en-GB grouping", () => {
    expect(formatWhole(6713)).toBe("6,713");
    expect(formatWhole(3251)).toBe("3,251");
    expect(formatWhole(213)).toBe("213");
    expect(formatWhole(0)).toBe("0");
  });

  it("REQ-MOT-06 counts from 0, never passes the value, never falls back and ends exact", () => {
    for (const value of [6713, 3251, 213]) {
      expect(countAt(value, 0)).toBe(0);
      let last = 0;
      for (let elapsed = 0; elapsed < COUNT_MS; elapsed += 7) {
        const shown = countAt(value, elapsed);
        expect(shown).toBeGreaterThanOrEqual(last);
        // The exact value shows only once the count has ended.
        expect(shown).toBeLessThan(value);
        expect(Number.isInteger(shown)).toBe(true);
        last = shown;
      }
      expect(countAt(value, COUNT_MS)).toBe(value);
      expect(countAt(value, COUNT_MS * 3)).toBe(value);
    }
  });

  it("REQ-MOT-06 eases out: most of the way there in the first half", () => {
    expect(countAt(6713, COUNT_MS / 2)).toBeGreaterThan(6713 * 0.9);
    expect(COUNT_MS).toBe(1400);
  });
});

describe("CountUp's markup", () => {
  it("REQ-MOT-06 REQ-CNT-01 the static HTML holds the exact value, heard once", () => {
    const host = render(renderToStaticMarkup(<CountUp value={6713} />));
    const count = host.firstElementChild;
    expect(count?.hasAttribute("data-count-up")).toBe(true);
    expect(spokenText(host)).toBe("6,713");
    const sr = host.querySelector(".sr-only");
    expect(sr?.textContent).toBe("6,713");
    expect(sr?.closest('[aria-hidden="true"]')).toBeNull();
    const digits = host.querySelector('[data-part="digits"]');
    expect(digits?.textContent).toBe("6,713");
    expect(digits?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("REQ-MOT-06 REQ-PERF-03 the digits sit over a hidden copy of the exact value in tabular figures, so the width never changes", () => {
    const host = render(renderToStaticMarkup(<CountUp value={3251} />));
    const count = host.firstElementChild;
    expect(count?.getAttribute("class")).toContain("tabular-nums");
    const grid = host.querySelector('[aria-hidden="true"]');
    expect(grid?.getAttribute("class")).toContain("inline-grid");
    const [ghost, digits] = [...(grid?.children ?? [])];
    expect(ghost?.textContent).toBe("3,251");
    expect(ghost?.getAttribute("class")).toContain("invisible");
    for (const cell of [ghost, digits]) {
      expect(cell?.getAttribute("class")).toContain("col-start-1");
      expect(cell?.getAttribute("class")).toContain("row-start-1");
    }
  });
});

describe("the whole numbers in the content", () => {
  it("REQ-MOT-06 REQ-CNT-05 only the real whole figures count, each written as its own value", () => {
    const counted = studies.flatMap((study) =>
      study.kind === "full"
        ? [...study.results, ...study.listing.metrics]
            .filter((row) => row.whole !== undefined)
            .map((row) => [study.slug, row.label, row.value, row.whole])
        : [],
    );
    expect(counted).toEqual([
      ["coup-online", "Accounts", "6,713", 6713],
      ["coup-online", "Matches", "3,251", 3251],
      ["coup-online", "Accounts", "6,713", 6713],
      ["coup-online", "Matches", "3,251", 3251],
      ["archelab", "Unique visitors", "213", 213],
      ["archelab", "Unique visitors", "213", 213],
    ]);
    for (const [, , value, whole] of counted) {
      expect(Number.isInteger(whole)).toBe(true);
      expect(formatWhole(whole as number)).toBe(value);
    }
    // Text figures stay text.
    for (const row of [
      ...full("making-of").results,
      ...full("making-of").listing.metrics,
    ]) {
      expect(row.whole).toBeUndefined();
    }
  });

  it("REQ-MOT-06 a study's results count only the whole figures; text figures render as text", () => {
    const coup = render(
      renderToStaticMarkup(
        <StudyResults results={full("coup-online").results} />,
      ),
    );
    expect(coup.querySelectorAll("[data-count-up]")).toHaveLength(2);
    expect(
      [...coup.querySelectorAll("dl > *")].map((card) =>
        spokenText(card.querySelector("dd") as Element),
      ),
    ).toEqual(["6,713", "3,251"]);

    const making = render(
      renderToStaticMarkup(
        <StudyResults results={full("making-of").results} />,
      ),
    );
    expect(making.querySelector("[data-count-up]")).toBeNull();
    expect(making.textContent).toContain("Under 4.2 ms");
  });
});

describe("startCountUp", () => {
  it("REQ-MOT-06 REQ-PERF-01 a number in view or above when it starts stays as it is", () => {
    for (const top of [100, -300]) {
      const page = createPage(top);
      const stop = start(page.digits, 6713, page.options);
      expect(page.observers).toHaveLength(0);
      expect(page.digits.textContent).toBe("6,713");
      stop();
      expect(page.digits.textContent).toBe("6,713");
      page.host.remove();
    }
  });

  it("REQ-MOT-06 REQ-CNT-05 a figure jumped past, from any distance, keeps its value for good", () => {
    for (const from of [SCREEN * 3, SCREEN + 300]) {
      const page = createPage(from);
      start(page.digits, 6713, page.options);
      page.moveTo(-500);
      expect(page.digits.textContent).toBe("6,713");
      expect(page.observers.every((one) => !one.isConnected)).toBe(true);
      for (const top of [-20, 200, SCREEN - 10, SCREEN + 300, 200]) {
        page.moveTo(top);
        expect(page.digits.textContent).toBe("6,713");
      }
      expect(page.waitingFrames).toBe(0);
    }
  });

  it("REQ-MOT-06 waits at 0 unseen below the screen, counts once wholly on screen and ends exact", () => {
    const page = createPage(3000);
    start(page.digits, 6713, page.options);
    // Out of reach: as it is.
    expect(page.digits.textContent).toBe("6,713");

    page.moveTo(SCREEN + 300);
    expect(page.digits.textContent).toBe("0");

    // Partly on screen: still 0.
    page.moveTo(SCREEN - 10);
    expect(page.digits.textContent).toBe("0");
    expect(page.waitingFrames).toBe(0);

    page.moveTo(SCREEN - 200);
    expect(page.waitingFrames).toBe(1);
    const shown: number[] = [];
    for (let at = 0; at < COUNT_MS; at += 100) {
      page.advance(100);
      shown.push(Number(page.digits.textContent?.replace(/,/g, "")));
    }
    page.advance(100);
    expect(page.digits.textContent).toBe("6,713");
    expect(shown.every((n, i) => i === 0 || n >= (shown[i - 1] ?? 0))).toBe(
      true,
    );
    expect(page.waitingFrames).toBe(0);
    expect(page.observers.every((o) => !o.isConnected)).toBe(true);

    // Once only: scrolling away and back changes nothing.
    page.moveTo(3000);
    page.moveTo(200);
    expect(page.digits.textContent).toBe("6,713");
  });

  it("REQ-MOT-06 screen readers hear the exact value all through the count, and the width's copy never changes", () => {
    const page = createPage(SCREEN + 100);
    start(page.digits, 6713, page.options);
    page.moveTo(SCREEN - 200);
    page.advance(300);
    expect(page.digits.textContent).not.toBe("6,713");
    expect(spokenText(page.host)).toBe("6,713");
    expect(page.host.querySelector(".invisible")?.textContent).toBe("6,713");
  });

  it("REQ-MOT-06 passed unseen, in one jump, it stays as it is", () => {
    const page = createPage(SCREEN + 100);
    start(page.digits, 6713, page.options);
    expect(page.digits.textContent).toBe("0");
    page.moveTo(-500);
    expect(page.digits.textContent).toBe("6,713");
    expect(page.observers.every((o) => !o.isConnected)).toBe(true);
  });

  it("REQ-MOT-06 out of reach again before it counts, it shows the real figure", () => {
    const page = createPage(SCREEN + 100);
    start(page.digits, 6713, page.options);
    expect(page.digits.textContent).toBe("0");
    page.moveTo(SCREEN * 3);
    expect(page.digits.textContent).toBe("6,713");
  });

  it("REQ-MOT-06 REQ-A11Y-03 REQ-A11Y-04 calm keeps it as it is, and calm turning on mid count writes the exact value", () => {
    const still = createPage(SCREEN + 100);
    start(still.digits, 6713, { ...still.options, calm: calmOf(true) });
    expect(still.observers).toHaveLength(0);
    expect(still.digits.textContent).toBe("6,713");

    const calm = calmOf(false);
    const page = createPage(SCREEN + 100);
    start(page.digits, 6713, { ...page.options, calm });
    page.moveTo(SCREEN - 200);
    page.advance(200);
    expect(page.digits.textContent).not.toBe("6,713");
    calm.set(true);
    expect(page.digits.textContent).toBe("6,713");
    expect(page.waitingFrames).toBe(0);
    expect(calm.listenerCount).toBe(0);
  });

  it("REQ-MOT-06 REQ-MOT-05 inside a block a reveal still holds hidden, it counts when that reveal plays", async () => {
    const page = createPage(SCREEN + 100);
    const block = document.createElement("div");
    block.setAttribute(REVEAL_WAITING, "");
    page.host.replaceWith(block);
    block.append(page.host);
    start(page.digits, 6713, page.options);
    page.moveTo(SCREEN - 200);
    expect(page.waitingFrames).toBe(0);
    expect(page.digits.textContent).toBe("0");

    block.removeAttribute(REVEAL_WAITING);
    await Promise.resolve();
    expect(page.waitingFrames).toBe(1);
    page.advance(COUNT_MS);
    expect(page.digits.textContent).toBe("6,713");
  });

  it("REQ-MOT-06 a hidden tab, with no frames, still ends on the exact value", () => {
    vi.useFakeTimers();
    const page = createPage(SCREEN + 100);
    start(page.digits, 6713, page.options);
    page.moveTo(SCREEN - 200);
    expect(page.digits.textContent).toBe("0");
    vi.advanceTimersByTime(COUNT_MS + 300);
    expect(page.digits.textContent).toBe("6,713");
    expect(page.waitingFrames).toBe(0);
  });

  it("REQ-MOT-06 REQ-SCR-04 its teardown mid count leaves the exact value and stops every observer", () => {
    const page = createPage(SCREEN + 100);
    const stop = start(page.digits, 6713, page.options);
    page.moveTo(SCREEN - 200);
    page.advance(100);
    stop();
    expect(page.digits.textContent).toBe("6,713");
    expect(page.waitingFrames).toBe(0);
    expect(page.observers.every((o) => !o.isConnected)).toBe(true);
    stop();
    expect(page.digits.textContent).toBe("6,713");
  });

  it("REQ-MOT-06 a browser with no IntersectionObserver shows it as it is", () => {
    const page = createPage(SCREEN + 100);
    start(page.digits, 6713, { ...page.options, createObserver: null });
    expect(page.digits.textContent).toBe("6,713");
  });
});

describe("CountUp on the page", () => {
  it("REQ-MOT-06 REQ-PERF-04 starts nothing before first content, and hydrates the server's HTML with the exact value in place", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = renderToStaticMarkup(<CountUp value={213} />);
    const served = host.innerHTML;
    expect(host.textContent).toContain("213");
    const recovered = vi.fn();
    const root = await act(async () =>
      hydrateRoot(host, <CountUp value={213} />, {
        onRecoverableError: recovered,
      }),
    );
    expect(recovered).not.toHaveBeenCalled();
    expect(host.innerHTML).toBe(served);
    const digits = host.querySelector<HTMLElement>('[data-part="digits"]');
    expect(mocks.scheduled).toHaveLength(1);
    expect(digits?.textContent).toBe("213");
    // jsdom has no IntersectionObserver: as it is.
    await act(async () => {
      for (const run of mocks.scheduled) run();
    });
    expect(digits?.textContent).toBe("213");
    await act(async () => {
      root.unmount();
    });
    expect(host.innerHTML).toBe("");
  });
});

import { readFileSync } from "node:fs";

import { act, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "@/app/page";
import { fullStudies, shortStudies, studyHref } from "@/content";
import { about } from "@/content/about";
import {
  headlineParts,
  headlines,
  heroCopy,
  STATIC_TIER,
  tierChangeHint,
  tierLabel,
} from "@/content/hero";
import { contactFormCopy } from "@/content/contact-form";
import { isMarker } from "@/content/markers";
import { pages } from "@/content/pages";
import { passViewer } from "@/content/passes";
import { services } from "@/content/services";
import { site } from "@/content/site";
import { chapterOrder, story } from "@/content/story";
import { BLOOM_ROOMS } from "@/engine/runtime/story";
import type { EngineEvent } from "@/engine/types";
import {
  DENSE_SOFT,
  PLATE_ALPHA,
  PLATE_SOFT,
  VEIL_DENSE,
  VEIL_OPEN,
  VEIL_TEXT,
} from "@/components/story/story-veil";
import {
  COVER_SKIPS,
  FAILSAFE_MARGIN_MS,
  LOADER_OFF_ATTRIBUTE,
} from "@/components/loader/loader-config";
import { calmStore } from "@/lib/calm-store";
import { LIFT_LIMIT_MS } from "@/lib/loader-store";
import { tierStore } from "@/lib/tier-store";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import { AboutSection } from "./about-section";
import { BloomSection } from "./bloom-section";
import { ContactSection } from "./contact-section";
import { FieldNote } from "./field-note";
import { FieldStill } from "./field-still";
import { FIELD_STILLS } from "./field-stills";
import { Hero } from "./hero";
import { HELD_BEFORE_HYDRATION, HeroHeadline } from "./hero-headline";
import { MakingOfSection } from "./making-of-section";
import { PointerRing } from "./pointer-ring";
import { TierReadout } from "./tier-readout";
import { FINE_POINTER_QUERY } from "./use-fine-pointer";
import { WorkSection } from "./work-section";

const copy = heroCopy(STATIC_TIER);

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

/** A height set on an element itself: a minimum or a fixed one, at any width. */
function heightClasses(element: Element | null | undefined) {
  return classesOf(element).filter((name) => /(?:^|:)(?:min-h|h)-/.test(name));
}

/** The room an element keeps above and below its content, at any width. */
function roomClasses(element: Element | null | undefined) {
  return classesOf(element).filter((name) => /(?:^|:)p[ytb]?-/.test(name));
}

function allClasses(host: Element) {
  return [host, ...host.querySelectorAll("[class]")]
    .map((node) => node.getAttribute("class") ?? "")
    .join(" ");
}

/** The words a link says, its aria-hidden arrows left out. */
function linkName(link: Element) {
  return [...link.childNodes]
    .filter(
      (node) =>
        !(
          node instanceof Element && node.getAttribute("aria-hidden") === "true"
        ),
    )
    .map((node) => node.textContent)
    .join("")
    .trim();
}

/** The text a screen reader reaches: aria-hidden parts left out. */
function spokenText(element: Element | null | undefined): string {
  if (!element) return "";
  return [...element.childNodes]
    .map((node) => {
      if (node instanceof Element) {
        return node.getAttribute("aria-hidden") === "true"
          ? ""
          : spokenText(node);
      }
      return node.textContent ?? "";
    })
    .join("");
}

const ready = (tier: 1 | 2 | 3, particles = tier === 3 ? 0 : 100_000) =>
  ({ type: "ready", tier, particles }) as const satisfies EngineEvent;

// A client component mounted in jsdom, with the stores it reads.
let container: HTMLDivElement;
let root: Root;

async function mount(element: ReactElement) {
  await act(async () => {
    root.render(element);
  });
}

async function report(event: EngineEvent) {
  await act(async () => {
    tierStore.apply(event);
  });
}

async function setCalm(on: boolean) {
  await act(async () => {
    calmStore.setChosen(on);
  });
}

/** Stands in for matchMedia: true answers the fine pointer query. */
function stubPointer(isFine: boolean) {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: media === FINE_POINTER_QUERY ? isFine : false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function useLiveRoot() {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    tierStore.reset();
    calmStore.setChosen(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

describe("Hero", () => {
  it("REQ-A11Y-06 the violet eyebrow is as wide as its words and brings a dense plate, which the dot glides past", () => {
    const eyebrow = render(<Hero />).querySelector("p.text-violet");
    expect(eyebrow?.textContent).toBe(heroCopy(STATIC_TIER).eyebrow);
    expect(classesOf(eyebrow)).toEqual(
      expect.arrayContaining(["justify-self-start", "relative", "isolate"]),
    );
    const plate = eyebrow?.firstElementChild;
    expect(plate?.getAttribute("data-part")).toBe("dense-plate");
    expect(plate?.getAttribute("aria-hidden")).toBe("true");
    expect(plate?.textContent).toBe("");
    expect(classesOf(plate)).toEqual(
      expect.arrayContaining(["absolute", "-inset-1", "-z-10"]),
    );
  });

  it("REQ-A11Y-06 the dense plate makes VEIL_DENSE over the page's plate, with its soft edge", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const rule =
      /\[data-part="dense-plate"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain(
      `calc(100% * (1 - (1 - ${VEIL_DENSE}) / (1 - ${VEIL_TEXT})))`,
    );
    expect(rule).toContain("var(--color-void)");
    expect(rule).toContain(`border-radius: ${DENSE_SOFT / 2}px`);
    expect(rule).toContain(
      `box-shadow: 0 0 ${DENSE_SOFT}px ${DENSE_SOFT / 2}px var(--plate)`,
    );

    expect(VEIL_DENSE).toBeGreaterThan(VEIL_TEXT);
  });

  it("REQ-MOT-04 the hero's actions, Skip intro and the Calm switch lift as pills; the phone's text-link forms keep no glow round them, and only the forward arrow nudges", () => {
    const hero = render(<Hero />);
    const see = hero.querySelector('a[href="/work"]');
    const message = hero.querySelector('a[href="/contact"]');
    const skip = hero.querySelector('a[href="#work"]');
    const calm = hero.querySelector('[role="switch"]');

    for (const control of [see, message, skip, calm]) {
      expect(classesOf(control)).toEqual(
        expect.arrayContaining(["group/pill", "hover:-translate-y-0.5"]),
      );
    }
    for (const textLink of [message, skip]) {
      expect(classesOf(textLink)).toEqual(
        expect.arrayContaining(["max-sm:shadow-none!", "max-sm:ring-0!"]),
      );
    }
    const nudge = "group-hover/pill:transform-[translateX(3px)]";
    expect(classesOf(see?.querySelector("svg"))).toContain(nudge);
    expect(classesOf(message?.querySelector("svg"))).toContain(nudge);
    for (const icon of skip?.querySelectorAll("svg") ?? []) {
      expect(classesOf(icon)).not.toContain(nudge);
    }
  });

  it("REQ-CNT-10 the h1 holds the tier 3 headline in two lines, the second muted", () => {
    const h1s = render(<Hero />).querySelectorAll("h1");
    expect(h1s).toHaveLength(1);
    const h1 = h1s[0];
    expect(h1?.textContent).toBe(headlines.still);
    const second = h1?.querySelector("span");
    expect(second?.textContent).toBe(headlineParts.second.still);
    expect(classesOf(second)).toEqual(
      expect.arrayContaining(["block", "text-muted"]),
    );
    expect(h1?.firstChild?.textContent?.trim()).toBe(headlineParts.first);
  });

  it("REQ-PERF-03 the other headline reserves its two lines in the h1's cell through a hidden ::before", () => {
    const h1 = render(<Hero />).querySelector("h1");
    const cell = h1?.parentElement;
    expect(cell?.getAttribute("data-reserve")).toBe(
      `${headlineParts.first}\n${headlineParts.second.gpu}`,
    );
    expect(classesOf(cell)).toEqual(
      expect.arrayContaining([
        "grid",
        "before:content-[attr(data-reserve)]",
        "before:invisible",
        "before:col-start-1",
        "before:row-start-1",
        "before:whitespace-pre-line",
      ]),
    );
    expect(classesOf(h1)).toEqual(
      expect.arrayContaining(["col-start-1", "row-start-1"]),
    );
  });

  it("REQ-PERF-03 the static HTML text never states the tier 1 and 2 line", () => {
    const text = render(<Hero />).textContent ?? "";
    expect(text).not.toContain(headlineParts.second.gpu);
    expect(text).not.toContain(headlines.gpu);
  });

  it("REQ-PERF-03 the reserved lines and the h1 share the same type", () => {
    const h1 = render(<HeroHeadline id="x" />).querySelector("h1");
    const h1Type = classesOf(h1)
      .filter((name) => !name.endsWith("-start-1"))
      .sort();
    const reservedType = classesOf(h1?.parentElement)
      .filter(
        (name) =>
          name.startsWith("before:font-") || name.startsWith("before:text-"),
      )
      .map((name) => name.replace("before:", ""))
      .sort();
    expect(reservedType).toEqual(h1Type);
  });

  it("REQ-NAV-01 the links in keyboard order: See the work, Send a message, Skip intro", () => {
    const links = [...render(<Hero />).querySelectorAll("a")].map((link) => [
      linkName(link),
      link.getAttribute("href"),
    ]);
    expect(links).toEqual([
      [copy.primaryAction, "/work"],
      [copy.secondaryAction, "/contact"],
      [copy.cornerControl, "#work"],
    ]);
  });

  it("REQ-NAV-01 every hero target is at least 44 px tall", () => {
    const host = render(<Hero />);
    for (const target of host.querySelectorAll("a, button")) {
      const heights = classesOf(target).filter((name) =>
        /^(?:max-sm:)?min-h-1[13]$/.test(name),
      );
      // Sideways on a phone the 52 px actions come down to 44 px, no lower.
      expect(
        classesOf(target).filter(
          (name) => /:min-h-/.test(name) && !/:min-h-1[13]$/.test(name),
        ),
      ).toEqual([]);
      expect(heights.length, linkName(target)).toBeGreaterThan(0);
      expect(classesOf(target)).not.toContain("max-sm:min-h-0");
    }
  });

  it("REQ-NAV-01 the hero fills the screen below the bar at each of the bar's heights: one row of 68 px, 100 px from 1024 px", () => {
    const box = render(<Hero />).querySelector("section > div");
    const heights = classesOf(box).filter((name) => /min-h-\[calc/.test(name));
    expect(heights.sort()).toEqual([
      "lg:min-h-[calc(100svh_-_6.25rem)]",
      "min-h-[calc(100svh_-_4.25rem)]",
    ]);
  });

  it("REQ-NAV-01 on phones Send a message and Skip intro share a row, the arrow after the words; from 640 px Skip intro is a pill with the arrow before them", () => {
    const host = render(<Hero />);
    const [primary, send, skip] = [...host.querySelectorAll("a")];
    expect(classesOf(primary)).toContain("max-sm:col-span-2");
    expect(classesOf(send)).toContain("justify-self-start");
    expect(classesOf(skip)).toEqual(
      expect.arrayContaining(["justify-self-end", "sm:justify-self-start"]),
    );
    const arrows = [...(skip?.querySelectorAll("svg") ?? [])];
    expect(arrows).toHaveLength(2);
    expect(skip?.firstElementChild).toBe(arrows[0]);
    expect(skip?.lastElementChild).toBe(arrows[1]);
    expect(classesOf(arrows[0])).toContain("max-sm:hidden");
    expect(classesOf(arrows[1])).toContain("sm:hidden");
  });

  it("REQ-NAV-01 on a phone held sideways the hero is one grid: the words, the dot's box beside them, and the row under them starting at its first column with See the work", () => {
    const sideways = "sm:max-lg:[@media(max-height:30rem)]:";
    const host = render(<Hero />);
    const box = host.querySelector("section > div");
    expect(classesOf(box)).toContain(
      `${sideways}grid-cols-[repeat(3,max-content)_minmax(0,1fr)]`,
    );
    // Every block between the grid and its cells dissolves.
    const dot = host.querySelector('[data-stage="dot"]')?.parentElement;
    const cells = [dot, ...host.querySelectorAll("a, [role=switch]")];
    for (const cell of cells) {
      for (
        let block = cell?.parentElement;
        block && block !== box;
        block = block.parentElement
      ) {
        expect(classesOf(block)).toContain(`${sideways}contents`);
      }
    }
    expect(classesOf(dot ?? null)).toEqual(
      expect.arrayContaining([
        `${sideways}col-start-4`,
        `${sideways}row-span-3`,
        `${sideways}row-start-1`,
      ]),
    );
    expect(classesOf(host.querySelector('a[href="/work"]'))).toContain(
      `${sideways}col-start-1`,
    );
  });

  it("REQ-A11Y-06 on phones the hero paints over the field chapter's plates, which would grey its last row", () => {
    const box = render(<Hero />).querySelector("section > div");
    expect(classesOf(box)).toEqual(
      expect.arrayContaining([
        "max-sm:relative",
        "max-sm:z-1",
        "sm:max-lg:[@media(max-height:30rem)]:relative",
        "sm:max-lg:[@media(max-height:30rem)]:z-1",
      ]),
    );
  });

  it("REQ-SCR-01 REQ-A11Y-05 the hero is the section named Intro, with one empty hidden box for the dot", () => {
    const section = render(<Hero />).querySelector("section");
    expect(section?.getAttribute("aria-label")).toBe(site.names.intro);
    expect(section?.dataset.chapter).toBe("hero");
    const dots = section?.querySelectorAll('[data-stage="dot"]') ?? [];
    expect(dots).toHaveLength(1);
    expect(dots[0]?.childNodes).toHaveLength(0);
    expect(dots[0]?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("REQ-A11Y-03 the scroll cue is hidden from assistive technology and never moves", () => {
    const host = render(<Hero />);
    const cue = [...host.querySelectorAll('[aria-hidden="true"]')].find(
      (node) => node.textContent === copy.scrollCue,
    );
    expect(cue).toBeDefined();
    expect(
      allClasses(cue as Element)
        .split(/\s+/)
        .filter((name) => /animate|transition/.test(name)),
    ).toEqual([]);
  });

  it("REQ-A11Y-04 the hero's foot carries the Calm switch, off in the static HTML", () => {
    const host = render(<Hero />);
    const switches = host.querySelectorAll('button[role="switch"]');
    expect(switches).toHaveLength(1);
    expect(switches[0]?.getAttribute("aria-checked")).toBe("false");
    expect(switches[0]?.textContent).toContain("Calm mode");
  });

  it("REQ-CNT-10 the phone readout says nothing in the static HTML", () => {
    const host = render(<Hero />);
    const readout = [...host.querySelectorAll("p")].find((node) =>
      classesOf(node).includes("sm:hidden"),
    );
    expect(readout).toBeDefined();
    expect(readout?.textContent).toBe("");
  });
});

describe("HeroHeadline with the tier store", () => {
  useLiveRoot();

  function cell() {
    const h1 = container.querySelector("h1");
    return {
      h1,
      text: h1?.textContent,
      reserve: h1?.parentElement?.getAttribute("data-reserve"),
    };
  }

  beforeEach(async () => {
    await mount(<HeroHeadline id="x" />);
  });

  it("REQ-CNT-10 before the engine reports, the h1 holds the tier 3 line", () => {
    expect(cell().text).toBe(headlines.still);
    expect(cell().reserve).toBe(
      `${headlineParts.first}\n${headlineParts.second.gpu}`,
    );
  });

  it.each([
    [1, "probe-pass"],
    [2, "no-webgpu"],
  ] as const)(
    "REQ-CNT-10 tier %i switches the h1 to the tiers 1 and 2 line once it has drawn, and reserves the tier 3 line",
    async (tier, reason) => {
      const before = cell().h1;
      await report({ type: "tierChosen", tier, reason });
      expect(cell().text).toBe(headlines.still);

      await report(ready(tier));
      expect(cell().text).toBe(headlines.gpu);
      expect(cell().reserve).toBe(
        `${headlineParts.first}\n${headlineParts.second.still}`,
      );
      expect(cell().h1).toBe(before);
    },
  );

  it("REQ-CNT-10 tier 3 keeps the tier 3 line", async () => {
    await report({ type: "tierChosen", tier: 3, reason: "save-data" });
    await report(ready(3));
    expect(cell().text).toBe(headlines.still);
  });

  it("REQ-CNT-10 the tier 3 line returns when the tier drops, and while a lost tier 1 is rebuilt as tier 2", async () => {
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    expect(cell().text).toBe(headlines.gpu);

    await report({ type: "tierChosen", tier: 2, reason: "device-lost" });
    expect(cell().text).toBe(headlines.still);
    await report(ready(2));
    expect(cell().text).toBe(headlines.gpu);

    await report({ type: "tierChosen", tier: 3, reason: "device-lost" });
    expect(cell().text).toBe(headlines.still);
  });

  it("REQ-CNT-01 a server render keeps the tier 3 line whatever the store holds", async () => {
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    const host = render(<Hero />);
    expect(host.querySelector("h1")?.textContent).toBe(headlines.still);
    expect(host.textContent).not.toContain(headlineParts.second.gpu);
  });
});

// In calm mode and under reduced motion no cover hides the swap, so the
// second line waits, hidden with its room kept, until the tier is known,
// then shows once.
describe("HeroHeadline holds its second line in calm mode and under reduced motion", () => {
  useLiveRoot();

  const REDUCED = "(prefers-reduced-motion: reduce)";
  const PRE_HYDRATION = HELD_BEFORE_HYDRATION.split(" ");

  function line() {
    const h1 = container.querySelector("h1");
    const span = h1?.querySelector("span");
    return {
      h1,
      span,
      words: span?.textContent,
      // Hydrated markup keeps React's comment between the text nodes.
      spoken: spokenText(h1).replace(/\s+/g, " ").trim(),
      reserve: h1?.parentElement?.getAttribute("data-reserve"),
      isHeld:
        classesOf(span).includes("invisible") &&
        span?.getAttribute("aria-hidden") === "true",
      isShown:
        !classesOf(span).includes("invisible") &&
        !span?.hasAttribute("aria-hidden") &&
        !PRE_HYDRATION.some((name) => classesOf(span).includes(name)),
    };
  }

  /** Stands in for matchMedia: true answers the reduced motion query. */
  function stubReducedMotion() {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: media === REDUCED,
      media,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("REQ-A11Y-03 REQ-A11Y-04 REQ-CNT-01 the static HTML holds the line only where the first paint script marked calm or reduced motion, so with no mark (JavaScript off, a blocked script, the cover) the tier 3 words show", () => {
    const span = render(<HeroHeadline id="x" />).querySelector("h1 span");
    expect(span?.textContent).toBe(headlineParts.second.still);
    expect(classesOf(span)).toEqual(expect.arrayContaining(PRE_HYDRATION));
    expect(classesOf(span)).not.toContain("invisible");
    expect(span?.hasAttribute("aria-hidden")).toBe(false);
    // Each hold is keyed on the html element's mark and nothing else, and
    // names exactly the two reasons the inline script writes.
    expect(PRE_HYDRATION).toHaveLength(2);
    const marks = PRE_HYDRATION.map(
      (name) => /^\[html\[([a-z-]+)=([a-z]+)\]_&\]:/.exec(name)?.slice(1) ?? [],
    );
    expect(marks).toEqual([
      [LOADER_OFF_ATTRIBUTE, "calm"],
      [LOADER_OFF_ATTRIBUTE, "reduced"],
    ]);
    for (const [, reason] of marks) {
      expect(COVER_SKIPS).toContain(reason);
    }
  });

  it("REQ-A11Y-03 REQ-A11Y-04 never stuck before hydration: the CSS hold runs the cover's failsafe keyframes in reverse, hidden through the delay that reduced motion leaves alone, then shown at the cover's own 11 s", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const name of PRE_HYDRATION) {
      const animation = /:\[animation:([^\]]+)\]$/.exec(name)?.[1];
      const [keyframes, duration, easing, delay, direction, fill] =
        animation?.split("_") ?? [];
      expect([keyframes, easing, direction, fill]).toEqual([
        "loader-failsafe",
        "ease-out",
        "reverse",
        "backwards",
      ]);
      expect(duration).toBe("0.3s");
      expect(Number.parseFloat(delay ?? "") * 1000).toBe(
        LIFT_LIMIT_MS + FAILSAFE_MARGIN_MS,
      );
    }
    // Played in reverse, the delay is filled with the keyframes' end.
    expect(css).toMatch(
      /@keyframes loader-failsafe \{\s*to \{\s*opacity: 0;\s*visibility: hidden;\s*\}\s*\}/,
    );
    const reducedRule =
      /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*::before,\s*::after \{([^}]*)\}/.exec(
        css,
      )?.[1];
    expect(reducedRule).toContain("animation-duration");
    expect(reducedRule).not.toContain("animation-delay");
  });

  it.each([
    [1, "probe-pass", "gpu"],
    [2, "no-webgpu", "gpu"],
    [3, "save-data", "still"],
  ] as const)(
    "REQ-A11Y-04 REQ-CNT-10 REQ-PERF-03 in calm mode the line is hidden, its room kept and out of the h1's name, until tier %i is ready, then shows once with its words",
    async (tier, reason, form) => {
      await setCalm(true);
      await mount(<HeroHeadline id="x" />);
      const before = line();
      expect(before.isHeld).toBe(true);
      expect(before.spoken).toBe(headlineParts.first);
      // The room of both forms stays: the h1 keeps the line, the reserve
      // the other form.
      expect(before.words).toBe(headlineParts.second.still);
      expect(before.reserve).toBe(
        `${headlineParts.first}\n${headlineParts.second.gpu}`,
      );

      await report({ type: "tierChosen", tier, reason });
      expect(line().isHeld).toBe(true);

      await report(ready(tier));
      const after = line();
      expect(after.isShown).toBe(true);
      expect(after.words).toBe(headlineParts.second[form]);
      expect(after.spoken).toBe(headlines[form]);
      expect(after.h1).toBe(before.h1);
      expect(after.span).toBe(before.span);
    },
  );

  it("REQ-A11Y-03 REQ-CNT-10 under OS reduced motion the line waits the same way, with calm mode off", async () => {
    stubReducedMotion();
    vi.resetModules();
    // Fresh stores, so the calm store reads the stubbed setting.
    const { HeroHeadline: Headline } = await import("./hero-headline");
    const fresh = await import("@/lib/tier-store");
    const calm = await import("@/lib/calm-store");
    expect(calm.calmStore.getSnapshot()).toEqual({
      calm: true,
      system: true,
      chosen: false,
    });

    await mount(<Headline id="x" />);
    expect(line().isHeld).toBe(true);
    expect(line().spoken).toBe(headlineParts.first);

    await act(async () => {
      fresh.tierStore.apply({
        type: "tierChosen",
        tier: 2,
        reason: "no-webgpu",
      });
    });
    expect(line().isHeld).toBe(true);
    await act(async () => {
      fresh.tierStore.apply(ready(2));
    });
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.gpu);
  });

  it("REQ-A11Y-04 REQ-CNT-01 hydration matches the static HTML, then the island holds the line itself, with no mismatch", async () => {
    await setCalm(true);
    await act(async () => {
      root.unmount();
    });
    container.remove();
    container = document.createElement("div");
    container.innerHTML = renderToString(<HeroHeadline id="x" />);
    document.body.append(container);
    expect(classesOf(container.querySelector("h1 span"))).toEqual(
      expect.arrayContaining(PRE_HYDRATION),
    );
    const onRecoverableError = vi.fn();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => {
      root = hydrateRoot(container, <HeroHeadline id="x" />, {
        onRecoverableError,
      });
    });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(line().isHeld).toBe(true);
    expect(
      PRE_HYDRATION.some((name) => classesOf(line().span).includes(name)),
    ).toBe(false);

    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.gpu);
  });

  it("REQ-A11Y-04 REQ-CNT-10 never stuck: with no tier LIFT_LIMIT_MS after mount the tier 3 words show, and a tier 1 or 2 field that draws later still swaps them", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await setCalm(true);
    await mount(<HeroHeadline id="x" />);
    await act(async () => {
      vi.advanceTimersByTime(LIFT_LIMIT_MS - 1);
    });
    expect(line().isHeld).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.still);

    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.gpu);
  });

  it("REQ-A11Y-04 REQ-CNT-10 calm turned off while the line waits keeps it waiting for the tier, so the words never shift; once shown, calm never hides it", async () => {
    await setCalm(true);
    await mount(<HeroHeadline id="x" />);
    await setCalm(false);
    expect(line().isHeld).toBe(true);

    await report({ type: "tierChosen", tier: 2, reason: "no-webgpu" });
    await report(ready(2));
    expect(line().isShown).toBe(true);

    await setCalm(true);
    expect(line().isShown).toBe(true);
    // A later change of tier swaps the words as before, never hides them.
    await report({ type: "tierChosen", tier: 2, reason: "device-lost" });
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.still);
  });

  it("REQ-A11Y-04 REQ-CNT-10 with calm off the line shows from mount, as before, and calm turned on later never hides it", async () => {
    await mount(<HeroHeadline id="x" />);
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.still);
    await setCalm(true);
    expect(line().isShown).toBe(true);
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    expect(line().spoken).toBe(headlines.gpu);
  });

  it("REQ-A11Y-04 REQ-CNT-10 a move to the home page in calm mode with the tier already ready shows the line at once, with that tier's words", async () => {
    await setCalm(true);
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    await mount(<HeroHeadline id="x" />);
    expect(line().isShown).toBe(true);
    expect(line().spoken).toBe(headlines.gpu);
  });
});

describe("TierReadout with the tier store", () => {
  useLiveRoot();

  const text = () => container.querySelector("p")?.textContent ?? "";

  it("REQ-CNT-10 the phone readout names the tier and the count the field reported, once it is ready", async () => {
    await mount(<TierReadout variant="hero" />);
    expect(text()).toBe("");
    // Plain text, so nothing is announced at load (REQ-A11Y-05).
    expect(container.querySelector('[role="status"], [aria-live]')).toBeNull();

    await report({ type: "tierChosen", tier: 2, reason: "phone" });
    expect(text()).toBe("");
    await report(ready(2, 100_000));
    expect(text()).toBe("Tier 2 · WebGL2 · 100K particles");
    // The dots are for the eye only.
    expect(spokenText(container.querySelector("p"))).toBe(
      "Tier 2  WebGL2  100K particles",
    );

    await report({ type: "tierChosen", tier: 3, reason: "device-lost" });
    expect(text()).toBe("");
    await report(ready(3));
    expect(text()).toBe("");
  });

  it.each([1, 2, 3] as const)(
    "REQ-CNT-10 REQ-A11Y-05 the field readout is plain text, not a live region, that shows tier %i only once it is ready, after a violet dot",
    async (tier) => {
      await mount(<TierReadout variant="field" />);
      expect(
        container.querySelector('[role="status"], [aria-live]'),
      ).toBeNull();
      const status = container.querySelector('[data-part="tier-readout"]');
      expect(status).not.toBeNull();
      expect(status?.textContent).toBe("");

      await report({ type: "tierChosen", tier, reason: "forced" });
      expect(status?.textContent).toBe("");
      await report(ready(tier));
      expect(status?.textContent).toBe(
        `${tierLabel(tier)} · ${tierChangeHint(null)}`,
      );
      const dot = status?.firstElementChild;
      expect(dot?.getAttribute("aria-hidden")).toBe("true");
      expect(classesOf(dot)).toContain("bg-violet");
    },
  );

  it("REQ-NAV-04 the field readout says where to change the tier: Ctrl K with a mouse, the search button on touch, muted after the tier", async () => {
    stubPointer(true);
    await mount(<TierReadout variant="field" />);
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    const hint = container.querySelector('[data-part="tier-change"]');
    expect(text()).toBe("Tier 1 · WebGPU · change in Ctrl K");
    expect(spokenText(hint).trim()).toBe("change in Ctrl K");
    expect(classesOf(hint)).toContain("text-muted");
    await act(async () => {
      root.unmount();
    });

    root = createRoot(container);
    stubPointer(false);
    await mount(<TierReadout variant="field" />);
    expect(text()).toBe("Tier 1 · WebGPU · change in search");
  });

  it("REQ-NAV-04 on an Apple device the readout names Command K", async () => {
    stubPointer(true);
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    await mount(<TierReadout variant="field" />);
    await report({ type: "tierChosen", tier: 2, reason: "no-webgpu" });
    await report(ready(2));
    expect(text()).toBe("Tier 2 · WebGL2 · change in ⌘ K");
  });
});

describe("FieldNote", () => {
  useLiveRoot();

  const note = () => container.querySelector("p")?.textContent ?? "";

  it("REQ-CNT-10 says nothing before the tier is ready", async () => {
    stubPointer(true);
    await mount(<FieldNote />);
    expect(note()).toBe("");
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    expect(note()).toBe("");
  });

  it.each([
    [true, story.field.notes.pointer],
    [false, story.field.notes.touch],
  ] as const)(
    "REQ-SCR-06 with a fine pointer %s, a live field shows its stir hint",
    async (isFine, words) => {
      stubPointer(isFine);
      await mount(<FieldNote />);
      await report({ type: "tierChosen", tier: 2, reason: "no-webgpu" });
      await report(ready(2));
      expect(note()).toBe(words);
    },
  );

  it("REQ-CNT-10 tier 3 says it is a still", async () => {
    stubPointer(true);
    await mount(<FieldNote />);
    await report({ type: "tierChosen", tier: 3, reason: "save-data" });
    await report(ready(3));
    expect(note()).toBe(story.field.notes.still);
  });

  it("REQ-A11Y-04 calm mode shows no note, and the hint returns when it ends", async () => {
    stubPointer(true);
    await mount(<FieldNote />);
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    await setCalm(true);
    expect(note()).toBe("");
    await setCalm(false);
    expect(note()).toBe(story.field.notes.pointer);
  });
});

describe("PointerRing", () => {
  useLiveRoot();

  function parts() {
    const section = container.querySelector("section");
    const ring = container.querySelector<HTMLElement>(
      '[data-part="pointer-ring"]',
    );
    if (section === null || ring === null) throw new Error("No ring");
    return { section, ring };
  }

  function pointer(
    target: EventTarget,
    type: string,
    { pointerType = "mouse", x = 0, y = 0 } = {},
  ) {
    const event = new Event(type, { bubbles: type === "pointermove" });
    Object.defineProperties(event, {
      pointerType: { value: pointerType },
      clientX: { value: x },
      clientY: { value: y },
    });
    act(() => {
      target.dispatchEvent(event);
    });
  }

  const isShown = () => parts().ring.dataset.shown === "true";

  async function liveField(tier: 1 | 2 | 3 = 1) {
    await report({ type: "tierChosen", tier, reason: "forced" });
    await report(ready(tier));
  }

  it("REQ-A11Y-05 is hidden from assistive technology, takes no pointer events and is absent from the static HTML's view", () => {
    const host = render(
      <section>
        <PointerRing />
      </section>,
    );
    const layer = host.querySelector("section > div");
    expect(layer?.getAttribute("aria-hidden")).toBe("true");
    expect(classesOf(layer)).toEqual(
      expect.arrayContaining(["pointer-events-none", "fixed"]),
    );
    const ring = host.querySelector('[data-part="pointer-ring"]');
    expect(classesOf(ring)).toEqual(
      expect.arrayContaining(["invisible", "size-11", "data-shown:visible"]),
    );
    expect(ring?.hasAttribute("data-shown")).toBe(false);
  });

  it("REQ-SCR-06 follows a mouse over the field chapter, its centre on the pointer, and leaves with it", async () => {
    stubPointer(true);
    await mount(
      <section>
        <PointerRing />
      </section>,
    );
    await liveField(1);
    const { section, ring } = parts();

    pointer(section, "pointermove", { x: 300, y: 200 });
    expect(isShown()).toBe(true);
    expect(ring.style.transform).toMatch(
      /^translate3d\(278px, 178px, 0(?:px)?\)$/,
    );

    pointer(section, "pointerleave");
    expect(isShown()).toBe(false);
  });

  it("REQ-SCR-06 ignores a pen or a finger", async () => {
    stubPointer(true);
    await mount(
      <section>
        <PointerRing />
      </section>,
    );
    await liveField(2);
    const { section } = parts();
    pointer(section, "pointermove", { pointerType: "touch", x: 10, y: 10 });
    expect(isShown()).toBe(false);
    pointer(section, "pointermove", { pointerType: "pen", x: 10, y: 10 });
    expect(isShown()).toBe(false);
  });

  it.each([
    ["before the field is ready", false, true, null],
    ["on tier 3", false, true, 3],
    ["without a fine pointer", false, false, 1],
    ["in calm mode", true, true, 1],
  ] as const)(
    "REQ-A11Y-03 REQ-SCR-06 shows nothing %s",
    async (_case, isCalm, isFine, tier) => {
      stubPointer(isFine);
      if (isCalm) await setCalm(true);
      const add = vi.spyOn(HTMLElement.prototype, "addEventListener");
      await mount(
        <section>
          <PointerRing />
        </section>,
      );
      if (tier !== null) await liveField(tier);
      pointer(parts().section, "pointermove", { x: 50, y: 50 });
      expect(isShown()).toBe(false);
      expect(add.mock.calls.filter(([type]) => type === "pointermove")).toEqual(
        [],
      );
    },
  );

  it("REQ-A11Y-04 REQ-SCR-04 calm mode and unmounting remove every listener and hide the ring", async () => {
    stubPointer(true);
    await mount(
      <section>
        <PointerRing />
      </section>,
    );
    await liveField(1);
    const { section } = parts();
    const removeArea = vi.spyOn(section, "removeEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    pointer(section, "pointermove", { x: 20, y: 20 });
    expect(isShown()).toBe(true);

    await setCalm(true);
    expect(isShown()).toBe(false);
    expect(removeArea.mock.calls.map(([type]) => type).sort()).toEqual([
      "pointerleave",
      "pointermove",
    ]);
    expect(removeWindow.mock.calls.map(([type]) => type)).toContain("scroll");
    pointer(section, "pointermove", { x: 30, y: 30 });
    expect(isShown()).toBe(false);

    await setCalm(false);
    pointer(section, "pointermove", { x: 30, y: 30 });
    expect(isShown()).toBe(true);

    removeArea.mockClear();
    removeWindow.mockClear();
    await act(async () => {
      root.unmount();
    });
    expect(removeArea.mock.calls.map(([type]) => type).sort()).toEqual([
      "pointerleave",
      "pointermove",
    ]);
    expect(removeWindow.mock.calls.map(([type]) => type)).toContain("scroll");
  });

  it("REQ-SCR-06 a scroll that carries the chapter out from under a still cursor hides the ring", async () => {
    stubPointer(true);
    await mount(
      <section>
        <PointerRing />
      </section>,
    );
    await liveField(1);
    const { section } = parts();
    let box = { top: 0, bottom: 800, left: 0, right: 1280 };
    section.getBoundingClientRect = () => box as DOMRect;
    pointer(section, "pointermove", { x: 400, y: 400 });
    expect(isShown()).toBe(true);

    box = { top: -900, bottom: -100, left: 0, right: 1280 };
    pointer(window, "scroll");
    expect(isShown()).toBe(false);

    box = { top: 0, bottom: 800, left: 0, right: 1280 };
    pointer(window, "scroll");
    expect(isShown()).toBe(true);
  });
});

describe("FieldStill, the wordmark on tier 3", () => {
  useLiveRoot();

  it("REQ-TIER-03 nothing before a tier is chosen, and nothing on tiers 1 and 2, which form the wordmark live", async () => {
    await mount(<FieldStill />);
    expect(container.querySelector("img")).toBeNull();
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report(ready(1));
    expect(container.querySelector("img")).toBeNull();
    await report({ type: "tierChosen", tier: 2, reason: "no-webgpu" });
    expect(container.querySelector("img")).toBeNull();
  });

  it("REQ-TIER-03 REQ-A11Y-05 tier 3 shows the wordmark's still, wide or tall, named for what it shows, loaded lazily; a failed load removes it", async () => {
    await mount(<FieldStill />);
    await report({ type: "tierChosen", tier: 3, reason: "save-data" });
    const image = container.querySelector("img");
    expect(image?.getAttribute("src")).toBe(FIELD_STILLS.wide);
    const source = container.querySelector("source");
    expect(source?.getAttribute("srcset")).toBe(FIELD_STILLS.tall);
    // In a window a little wider than tall the wide picture's sides, and the
    // T and the N with them, would be cut off.
    expect(source?.getAttribute("media")).toBe("(max-aspect-ratio: 5/4)");
    expect(image?.getAttribute("alt")).toBe(
      "The T7SEN wordmark formed in the particle field",
    );
    expect(image?.getAttribute("loading")).toBe("lazy");
    const still = container.querySelector('[data-part="field-still"]');
    expect(classesOf(still)).toContain("opacity-0");
    // The tall picture is as wide as the screen at its own shape, so no
    // letter is cut off at the sides. Its classes go by the same rule as the
    // choice of picture.
    expect(classesOf(still)).toContain("overflow-hidden");
    expect(classesOf(image)).toEqual(
      expect.arrayContaining([
        "[@media(max-aspect-ratio:5/4)]:aspect-9/16",
        "[@media(max-aspect-ratio:5/4)]:h-auto",
      ]),
    );

    await act(async () => {
      image?.dispatchEvent(new Event("load"));
    });
    expect(
      classesOf(container.querySelector('[data-part="field-still"]')),
    ).toContain("opacity-100");

    await act(async () => {
      container.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(container.querySelector("img")).toBeNull();
  });

  it("REQ-TIER-03 REQ-A11Y-06 the wordmark's still lies under no veil, as the study stills do, and makes each held plate after it the void at VEIL_TEXT", async () => {
    stubPointer(true);
    await mount(<BloomSection />);
    await report({ type: "tierChosen", tier: 3, reason: "save-data" });
    await report(ready(3));
    const still = container.querySelector('[data-part="field-still"]');
    // The picture alone: no void layer dims the wordmark.
    expect([...(still?.children ?? [])].map((child) => child.tagName)).toEqual([
      "PICTURE",
    ]);
    // With no open veil under them, the held plates make VEIL_TEXT on their
    // own while the still shows, and the class reaches all three.
    expect(classesOf(still)).toContain(
      `[&~*_[data-part=own-plate]]:[--plate:color-mix(in_srgb,var(--color-void)_${Math.round(VEIL_TEXT * 100)}%,transparent)]`,
    );
    expect(
      container.querySelectorAll(
        '[data-part="field-still"] ~ * [data-part="own-plate"]',
      ),
    ).toHaveLength(3);
  });
});

describe("BloomSection, the field chapter", () => {
  const section = () => render(<BloomSection />).querySelector("section");

  it("REQ-SCR-01 is the section named The particle field, its mono label heading read as Field", () => {
    const field = section();
    expect(field?.dataset.chapter).toBe("bloom");
    // Its address is "/#field" (REQ-NAV-06, D-170).
    expect(field?.id).toBe("field");
    expect(field?.getAttribute("aria-label")).toBe(site.names.field);
    const heading = field?.querySelector("h2");
    expect(heading?.textContent).toBe(
      `${story.labels.bloom.number} / ${story.labels.bloom.name}`,
    );
    expect(spokenText(heading)).toBe(story.labels.bloom.name);
    expect(heading?.hasAttribute("data-story-title")).toBe(false);
  });

  it("REQ-CNT-10 the readout and the note say nothing in the static HTML", () => {
    const field = section();
    expect(
      field?.querySelector('[data-part="tier-readout"]')?.textContent,
    ).toBe("");
    // Plain text: no live region announces the tier at load (REQ-A11Y-05).
    expect(field?.querySelector('[role="status"], [aria-live]')).toBeNull();
    expect(field?.textContent).not.toContain(tierLabel(1));
    for (const words of Object.values(story.field.notes)) {
      expect(field?.textContent).not.toContain(words);
    }
  });

  it("REQ-SCR-01 REQ-SCR-07 one screen holds through the chapter, label and readout at the top, the note at the bottom, in a room as long as the field's timeline", () => {
    const field = section();
    // The engine times the mark and the wordmark as progress through this
    // room, one length on phones and one from lg (runtime/story.ts,
    // BLOOM_ROOMS).
    expect(heightClasses(field)).toEqual([
      `min-h-[${Math.round(BLOOM_ROOMS.phone * 100)}svh]`,
      `lg:min-h-[${Math.round(BLOOM_ROOMS.desktop * 100)}svh]`,
    ]);
    // Sticky, so the three stay on screen while the wordmark forms, and a
    // stacking context of its own, so their plates sit under the words.
    const screen = field?.querySelector('[data-part="field-screen"]');
    expect(classesOf(screen)).toEqual(
      expect.arrayContaining(["sticky", "top-0", "h-svh", "isolate"]),
    );
    const frame = screen?.querySelector(".justify-between");
    expect(classesOf(frame)).toEqual(
      expect.arrayContaining(["h-full", "flex-col", "justify-between"]),
    );
    expect(frame?.firstElementChild?.querySelector("h2")).not.toBeNull();
    expect(
      frame?.firstElementChild?.querySelector('[data-part="tier-readout"]'),
    ).not.toBeNull();
    expect(frame?.lastElementChild?.querySelector("p")).not.toBeNull();
    expect(field?.querySelector('[data-part="pointer-ring"]')).not.toBeNull();
  });

  it("REQ-A11Y-06 the label, the readout and the note each bring their own plate, which the veil's plates leave to them", () => {
    const field = section();
    const held = [...(field?.querySelectorAll('[data-plate="own"]') ?? [])];
    expect(held).toHaveLength(3);
    for (const wrapper of held) {
      const plate = wrapper.firstElementChild;
      expect(plate?.getAttribute("data-part")).toBe("own-plate");
      expect(plate?.getAttribute("aria-hidden")).toBe("true");
      expect(classesOf(plate)).toEqual(
        expect.arrayContaining(["absolute", "-inset-4", "-z-10"]),
      );
    }
    expect(held[0]?.querySelector("h2")).not.toBeNull();
    expect(held[1]?.querySelector('[data-part="tier-readout"]')).not.toBeNull();
    expect(held[2]?.querySelector("p")).not.toBeNull();
  });

  it("REQ-A11Y-06 the held plate is the veil's own plate: the void at PLATE_ALPHA over the open veil, with its soft edge", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const rule = /\[data-part="own-plate"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain(
      `calc(100% * (1 - (1 - ${VEIL_TEXT}) / (1 - ${VEIL_OPEN})))`,
    );
    expect(rule).toContain("var(--color-void)");
    expect(rule).toContain(`border-radius: ${PLATE_SOFT / 2}px`);
    expect(rule).toContain(
      `box-shadow: 0 0 ${PLATE_SOFT}px ${PLATE_SOFT / 2}px var(--plate)`,
    );
    expect(PLATE_ALPHA).toBeCloseTo(1 - (1 - VEIL_TEXT) / (1 - VEIL_OPEN), 12);
  });

  it("REQ-TIER-03 REQ-A11Y-05 the static HTML holds no still; the wordmark's still waits for tier 3", () => {
    const field = section();
    expect(field?.querySelector("img")).toBeNull();
    expect(field?.querySelector('[data-part="field-still"]')).toBeNull();
  });
});

describe("WorkSection", () => {
  const section = () => render(<WorkSection />).querySelector("section");

  it("REQ-NAV-01 REQ-SCR-05 is Skip intro's target, with its label, its revealed title and its intro", () => {
    const work = section();
    expect(work?.id).toBe("work");
    expect(work?.dataset.chapter).toBe("work");
    const heading = work?.querySelector("h2");
    expect(heading?.id).toBe("work-heading");
    expect(heading?.textContent).toBe(pages.home.work.title);
    expect(heading?.hasAttribute("data-story-title")).toBe(true);
    expect(work?.getAttribute("aria-labelledby")).toBe("work-heading");
    expect(heading?.previousElementSibling?.textContent).toBe(
      `${story.labels.work.number} / ${story.labels.work.name}`,
    );
    expect(work?.querySelector("[data-story-intro]")?.textContent).toBe(
      pages.home.work.intro,
    );
  });

  it("REQ-CNT-02 the boxed link opens the full index, with its note in its name", () => {
    const index = section()?.querySelector('a[href="/work"]');
    expect(index?.textContent).toContain(pages.home.work.index.label);
    for (const word of pages.home.work.index.note) {
      expect(index?.textContent).toContain(word);
    }
  });

  it("REQ-SCR-01 each full study is a step of the chapter in study order, with one frame the field forms its shape in", () => {
    const steps = [
      ...(section()?.querySelectorAll("li[data-work-step]") ?? []),
    ];
    expect(steps.map((step) => step.getAttribute("data-work-step"))).toEqual(
      fullStudies.map((_study, index) => String(index)),
    );
    for (const [index, step] of steps.entries()) {
      const study = fullStudies[index];
      expect(step.querySelector("h3")?.textContent).toBe(study?.title);
      const frames = step.querySelectorAll('[data-stage="frame"]');
      expect(frames).toHaveLength(1);
      expect(frames[0]?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("REQ-CNT-07 every study links to its page in study order, the full rows first", () => {
    const links = [...(section()?.querySelectorAll('a[href^="/work/"]') ?? [])];
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      ...fullStudies.map((study) => studyHref(study.slug)),
      ...shortStudies.map((study) => studyHref(study.slug)),
    ]);
  });

  it("REQ-CNT-04 the short studies are cards after the rows, not steps, and only one in progress is marked", () => {
    const work = section();
    const cards = [...(work?.querySelectorAll("ul > li > article") ?? [])];
    expect(cards.map((card) => card.querySelector("h3")?.textContent)).toEqual(
      shortStudies.map((study) => study.title),
    );
    for (const card of cards) {
      expect(card.closest("[data-work-step]")).toBeNull();
      expect(card.querySelector('[data-stage="frame"]')).toBeNull();
    }
    expect(
      cards.map((card) => card.textContent?.includes("In progress")),
    ).toEqual(shortStudies.map((study) => study.inProgress));
  });

  it("REQ-CNT-09 the old site is one line away", () => {
    const v1 = section()?.querySelector('a[href="/v1"]');
    expect(linkName(v1 as Element)).toBe(pages.home.work.archive.link.label);
    expect(v1?.parentElement?.textContent).toContain(
      pages.home.work.archive.lead,
    );
  });
});

describe("MakingOfSection", () => {
  it("REQ-SCR-01 REQ-SCR-05 shows its label, its revealed title, a line true on every tier and the link to its study, as tall as its content", () => {
    const section = render(<MakingOfSection />).querySelector("section");
    expect(section?.dataset.chapter).toBe("making-of");
    const heading = section?.querySelector("h2");
    expect(heading?.textContent).toBe(pages.home.makingOf.title);
    expect(heading?.hasAttribute("data-story-title")).toBe(true);
    expect(heading?.previousElementSibling?.textContent).toBe(
      `${story.labels["making-of"].number} / ${story.labels["making-of"].name}`,
    );
    expect(section?.querySelector("[data-story-intro]")?.textContent).toBe(
      pages.home.makingOf.intro,
    );
    const links = [...(section?.querySelectorAll("a") ?? [])].map((link) => [
      linkName(link),
      link.getAttribute("href"),
    ]);
    expect(links).toEqual([
      [pages.home.makingOf.link.label, pages.home.makingOf.link.href],
    ]);
    // No room of its own: no height on the section.
    expect(heightClasses(section)).toEqual([]);
  });

  it("REQ-ENG-09 REQ-CNT-01 its words in the page's column, then the pass viewer, then one panel with the link to the full study and the tier table", () => {
    const section = render(<MakingOfSection />).querySelector("section");
    const [words, viewer, closing, ...rest] = [...(section?.children ?? [])];
    expect(rest).toEqual([]);

    expect(classesOf(words)).toEqual(
      expect.arrayContaining(["mx-auto", "max-w-7xl"]),
    );
    expect(words?.querySelector("h2")?.id).toBe("making-of-heading");
    expect(words?.querySelector("[data-story-intro]")).not.toBeNull();
    expect(viewer?.hasAttribute("data-pass-viewer")).toBe(true);
    expect(classesOf(viewer?.firstElementChild)).toEqual(
      expect.arrayContaining(["mx-auto", "max-w-7xl"]),
    );
    expect(viewer?.querySelectorAll("a, dl")).toHaveLength(0);

    expect(classesOf(closing)).toEqual(
      expect.arrayContaining(["mx-auto", "max-w-7xl"]),
    );
    expect(closing?.children).toHaveLength(1);
    const panel = closing?.firstElementChild;
    expect(classesOf(panel)).toEqual(
      expect.arrayContaining(["rounded-2xl", "border", "bg-surface"]),
    );
    const links = [...(panel?.querySelectorAll("a") ?? [])].map((link) => [
      linkName(link),
      link.getAttribute("href"),
    ]);
    expect(links).toEqual([
      [pages.home.makingOf.link.label, pages.home.makingOf.link.href],
    ]);
    expect(panel?.querySelector(".sr-only")?.textContent).toBe(
      passViewer.tiersName,
    );
    const rows = [...(panel?.querySelectorAll("dl > div") ?? [])];
    expect(
      rows.map((row) => [
        row.querySelector("dt")?.textContent,
        spokenText(row.querySelector("dt")).replace(/\s+/g, " ").trim(),
        row.querySelector("dd")?.textContent,
      ]),
    ).toEqual(
      passViewer.tiers.map((row) => [
        row.tier.join(" · "),
        row.tier.join(" "),
        row.value,
      ]),
    );
    expect(rows[2]?.querySelector("dd")?.textContent).toBe("Static image");
  });
});

describe("AboutSection", () => {
  const section = () => render(<AboutSection />).querySelector("section");

  it("REQ-CNT-08 REQ-SCR-05 holds the title, the real-time thread as the intro, and the skills under their labels", () => {
    const about_ = section();
    const heading = about_?.querySelector("h2");
    expect(heading?.textContent).toBe(about.heading);
    expect(heading?.hasAttribute("data-story-title")).toBe(true);
    const intro = about_?.querySelector("[data-story-intro]");
    expect(
      [...(intro?.querySelectorAll("p") ?? [])].map((p) => p.textContent),
    ).toEqual([...about.paragraphs]);
    const groups = [...(about_?.querySelectorAll("dl > div") ?? [])];
    expect(
      groups.map((group) => [
        group.querySelector("dt")?.textContent,
        group.querySelector("dd")?.textContent,
      ]),
    ).toEqual(
      about.skills.map((group) => [group.label, group.items.join(" · ")]),
    );
  });

  it("REQ-CNT-05 REQ-CNT-08 every address supplied and the CV request are pills, and nothing else is a link", () => {
    const about_ = section();
    for (const link of about_?.querySelectorAll("a") ?? []) {
      expect(classesOf(link), linkName(link)).toEqual(
        expect.arrayContaining(["rounded-full", "min-h-11"]),
      );
    }
    const links = [...(about_?.querySelectorAll("a") ?? [])].map((link) => [
      linkName(link),
      link.getAttribute("href"),
    ]);
    expect(links).toEqual([
      ...about.links
        .filter((link) => !isMarker(link.href))
        .map((link) => [link.label, link.href]),
      [about.cv.ask.label, "/contact"],
    ]);
    // An address not supplied yet: waiting-link.test.tsx.
  });

  it("REQ-SCR-01 leaves room above the words for the field's strands, and none after them", () => {
    const inner = section()?.firstElementChild;
    expect(roomClasses(inner)).toEqual(["pt-[45svh]", "pb-20", "lg:pb-32"]);
    expect(heightClasses(section())).toEqual([]);
    expect(heightClasses(inner)).toEqual([]);
  });
});

describe("ContactSection", () => {
  const section = () => render(<ContactSection />).querySelector("section");

  it("REQ-CNT-11 holds what T7SEN takes on: the two offers, the also line and the hiring line", () => {
    const contact = section();
    expect(
      [...(contact?.querySelectorAll("h3") ?? [])].map((h3) => h3.textContent),
    ).toEqual(services.offers.map((offer) => offer.title));
    for (const text of [
      ...services.offers.map((offer) => offer.description),
      services.also,
      services.hiring,
      pages.home.contact.servicesLabel,
    ]) {
      expect(contact?.textContent).toContain(text);
    }
  });

  it("REQ-FORM-01 REQ-SCR-05 its panel, which stands in front of the field's sky, holds the message form in the static HTML", () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key-stand-in");
    const contact = section();
    vi.unstubAllEnvs();
    const heading = contact?.querySelector("h2");
    expect(heading?.textContent).toBe(pages.home.contact.title);
    expect(heading?.hasAttribute("data-story-title")).toBe(true);
    const panels = contact?.querySelectorAll('[data-stage="contact"]') ?? [];
    expect(panels).toHaveLength(1);
    const form = panels[0]?.querySelector("form");
    expect(form?.getAttribute("aria-label")).toBe(contactFormCopy.name);
    expect(
      [...(form?.querySelectorAll("input, textarea") ?? [])].map((field) =>
        field.getAttribute("name"),
      ),
    ).toEqual(["role", "role", "role", "name", "email", "message"]);
    // Send waits for the island: the static button cannot be pressed.
    expect(form?.querySelector('button[type="submit"]')).toHaveProperty(
      "disabled",
      true,
    );
    // The form is here, so the panel no longer sends the visitor elsewhere.
    expect(panels[0]?.querySelector('a[href="/contact"]')).toBeNull();
  });

  it("REQ-FORM-01 with no site key the panel says the form is not set up and gives the address, with no fields", () => {
    const panel = section()?.querySelector('[data-stage="contact"]');
    expect(panel?.querySelectorAll("form, input, textarea")).toHaveLength(0);
    expect(panel?.textContent).toContain(
      contactFormCopy.failures["not-configured"].text,
    );
    expect(
      panel?.querySelector('a[href^="mailto:"]')?.getAttribute("href"),
    ).toBe(pages.contact.address.href);
  });

  it("REQ-SCR-01 the last chapter is as tall as its words, with no room above them", () => {
    const contact = section();
    expect(heightClasses(contact)).toEqual([]);
    expect(classesOf(contact)).not.toContain("justify-end");
    expect(heightClasses(contact?.firstElementChild)).toEqual([]);
    expect(roomClasses(contact?.firstElementChild)).toEqual([
      "py-20",
      "lg:py-32",
    ]);
  });
});

describe("HomePage", () => {
  const page = () => render(<HomePage />);

  it("REQ-SCR-01 renders the six chapters in order, and no other section", () => {
    const sections = [...page().querySelectorAll("section")];
    expect(sections.map((section) => section.dataset.chapter)).toEqual([
      ...chapterOrder,
    ]);
  });

  it("REQ-SCR-01 a hairline rule opens every chapter after the hero", () => {
    const [hero, ...rest] = [...page().querySelectorAll("section")];
    expect(classesOf(hero)).not.toContain("border-t");
    for (const section of rest) {
      expect(classesOf(section)).toEqual(
        expect.arrayContaining(["border-t", "border-raised"]),
      );
    }
  });

  it("REQ-SCR-01 REQ-NAV-01 the hero is its first screen below the bar and no more, with no room after it before the field chapter", () => {
    const hero = page().querySelector('section[data-chapter="hero"]');
    expect(
      classesOf(hero).filter((name) =>
        /(?:^|:)(?:min-h|h|p|py|pb)-/.test(name),
      ),
    ).toEqual([]);
    // Nothing after its one screen, the box the hero's own test sizes to
    // the screen below the bar.
    expect(hero?.children).toHaveLength(1);
  });

  it("REQ-SCR-01 every chapter is as tall as its content but the field chapter, the one held screen, whose room is on the section", () => {
    const host = page();
    for (const section of host.querySelectorAll("section")) {
      const heights = heightClasses(section);
      if (section.dataset.chapter === "bloom") {
        // One room on phones and one from lg.
        expect(heights).toHaveLength(2);
      } else {
        expect(heights, section.dataset.chapter).toEqual([]);
      }
    }
    // Nothing else in the page holds the screen: one element sticks, the
    // field chapter's.
    const held = [...host.querySelectorAll("section *")].filter((element) =>
      classesOf(element).some((name) => /(?:^|:)sticky$/.test(name)),
    );
    expect(
      held.map((element) => element.closest("section")?.dataset.chapter),
    ).toEqual(["bloom"]);
  });

  it("REQ-A11Y-05 each chapter holds one visually hidden scene line, true on every tier", () => {
    const host = page();
    for (const section of host.querySelectorAll<HTMLElement>(
      "[data-chapter]",
    )) {
      const chapter = section.dataset.chapter as (typeof chapterOrder)[number];
      const scenes = section.querySelectorAll("[data-scene]");
      expect(scenes).toHaveLength(1);
      expect(scenes[0]?.tagName).toBe("P");
      expect(scenes[0]?.className).toBe("sr-only");
      expect(scenes[0]?.textContent).toBe(story.scenes[chapter]);
    }
    expect(host.querySelectorAll("[data-scene]")).toHaveLength(6);
  });

  it("REQ-SCR-05 the work, making-of, about and contact titles are revealed, each intro in its title's chapter", () => {
    const host = page();
    expect(
      [...host.querySelectorAll("[data-story-title]")].map((title) => title.id),
    ).toEqual([
      "work-heading",
      "making-of-heading",
      "about-heading",
      "contact-heading",
    ]);
    for (const intro of host.querySelectorAll("[data-story-intro]")) {
      expect(
        intro.closest("section")?.querySelector("[data-story-title]"),
      ).not.toBeNull();
    }
  });

  it("REQ-NAV-01 Skip intro targets the work chapter, and See the work stays in the hero", () => {
    const host = page();
    const hero = host.querySelector('section[data-chapter="hero"]');
    const names = [...(hero?.querySelectorAll("a") ?? [])].map(linkName);
    expect(names).toContain(copy.primaryAction);
    const skip = [...(hero?.querySelectorAll("a") ?? [])].find(
      (link) => linkName(link) === copy.cornerControl,
    );
    expect(skip?.getAttribute("href")).toBe("#work");
    expect(
      host.querySelector<HTMLElement>("section#work")?.dataset.chapter,
    ).toBe("work");
  });

  it("REQ-CNT-11 the services sit inside the contact chapter, not at the top of the page", () => {
    const host = page();
    const contact = host.querySelector('section[data-chapter="contact"]');
    for (const offer of services.offers) {
      expect(contact?.textContent).toContain(offer.title);
    }
    expect(host.querySelector("#services")).toBeNull();
  });

  it("REQ-CNT-01 every chapter's text is in the static HTML, with nothing hidden by style and no tier 1 and 2 claim", () => {
    const host = page();
    // The one use of a style attribute: the making-of's five strips, each
    // with its place in the frame.
    const styled = [...host.querySelectorAll<HTMLElement>("[style]")];
    expect(styled.every((item) => item.matches("[data-pass-strip]"))).toBe(
      true,
    );
    expect(new Set(styled.flatMap((item) => [...item.style]))).toEqual(
      new Set(["--at", "--wide"]),
    );
    expect(host.querySelector("h1")?.textContent).toBe(headlines.still);
    const text = host.textContent ?? "";
    expect(text).not.toContain(headlineParts.second.gpu);
    for (const words of [
      pages.home.work.intro,
      pages.home.makingOf.intro,
      about.heading,
      pages.home.contact.title,
      ...fullStudies.map((study) => study.listing.line),
    ]) {
      expect(text).toContain(words);
    }
  });

  it("REQ-CNT-05 no link on the page points at an address not supplied yet", () => {
    for (const anchor of page().querySelectorAll("a")) {
      expect(isMarker(anchor.getAttribute("href") ?? "")).toBe(false);
    }
  });

  it("REQ-I18N-01 every class on the page is a logical one", () => {
    expect(findPhysicalClasses(allClasses(page()))).toEqual([]);
  });
});

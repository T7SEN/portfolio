import { describe, expect, it } from "vitest";

import { studySlugs } from "@/content";

import {
  drawnTier,
  MENU_MOVE,
  navDirection,
  navTypes,
  PAGE_MOVES,
  pathOf,
  STUDY_ORDER,
  studyMorph,
  studyOpening,
} from "./nav-direction";

const LIVE = { tier: 1, calm: false } as const;

describe("navDirection", () => {
  it("REQ-MOT-01 deeper is forward: home to a page, a page to a study", () => {
    expect(navDirection("/", "/work")).toBe("nav-forward");
    expect(navDirection("/", "/privacy")).toBe("nav-forward");
    expect(navDirection("/work", "/work/coup-online")).toBe("nav-forward");
    expect(navDirection("/about", "/work/archelab")).toBe("nav-forward");
    expect(navDirection("/", "/work/making-of")).toBe("nav-forward");
  });

  it("REQ-MOT-01 shallower is back: a study to a page, a page to home", () => {
    expect(navDirection("/work/coup-online", "/work")).toBe("nav-back");
    expect(navDirection("/work/coup-online", "/")).toBe("nav-back");
    expect(navDirection("/about", "/")).toBe("nav-back");
    expect(navDirection("/v1", "/")).toBe("nav-back");
  });

  it("REQ-MOT-01 between pages of one depth the bar's order decides: Home, Work, About, Contact, then Privacy and v1", () => {
    expect(navDirection("/work", "/about")).toBe("nav-forward");
    expect(navDirection("/about", "/contact")).toBe("nav-forward");
    expect(navDirection("/contact", "/privacy")).toBe("nav-forward");
    expect(navDirection("/privacy", "/v1")).toBe("nav-forward");
    expect(navDirection("/contact", "/work")).toBe("nav-back");
    expect(navDirection("/v1", "/privacy")).toBe("nav-back");
  });

  it("REQ-MOT-01 between studies the study order decides, as the previous and next cards say", () => {
    expect(navDirection("/work/making-of", "/work/coup-online")).toBe(
      "nav-forward",
    );
    expect(navDirection("/work/archelab", "/work/making-of")).toBe("nav-back");
    for (const [index, slug] of studySlugs.entries()) {
      const next = studySlugs[index + 1];
      if (next === undefined) continue;
      expect(navDirection(`/work/${slug}`, `/work/${next}`)).toBe(
        "nav-forward",
      );
      expect(navDirection(`/work/${next}`, `/work/${slug}`)).toBe("nav-back");
    }
  });

  it("REQ-MOT-01 no direction for a move that stays on the page or touches a path the site does not list", () => {
    expect(navDirection("/work", "/work")).toBeNull();
    expect(navDirection("/", "/#work")).toBeNull();
    expect(navDirection("/work", "/nothing-here")).toBeNull();
    expect(navDirection("/work/unknown", "/work")).toBeNull();
    expect(navDirection(null, "/work")).toBeNull();
    expect(navDirection("/work", "https://example.com/")).toBeNull();
  });

  it("REQ-MOT-01 a query, a fragment or a trailing slash never changes the direction", () => {
    expect(pathOf("/work/?view=all#top")).toBe("/work");
    expect(pathOf("/#contact")).toBe("/");
    expect(pathOf("//example.com")).toBeNull();
    expect(navDirection("/work?view=all", "/#about")).toBe("nav-back");
  });
});

describe("studyOpening", () => {
  it("REQ-MOT-02 from a home row on a drawn tier 1 or 2 with calm off, the field re-forms the study", () => {
    expect(studyOpening("/", "/work/coup-online", 1, false)).toBe("reform");
    expect(studyOpening("/#work", "/work/archelab", 2, false)).toBe("reform");
  });

  it("REQ-MOT-02 from /work, on tier 3 or before any tier has drawn, the title morphs", () => {
    expect(studyOpening("/work", "/work/coup-online", 1, false)).toBe("morph");
    expect(studyOpening("/", "/work/coup-online", 3, false)).toBe("morph");
    expect(studyOpening("/", "/work/coup-online", null, false)).toBe("morph");
    expect(studyOpening("/work/making-of", "/work/archelab", 2, false)).toBe(
      "morph",
    );
  });

  it("REQ-MOT-02 REQ-A11Y-03 REQ-A11Y-04 in calm mode or under reduced motion a study fades open, whatever the tier", () => {
    expect(studyOpening("/", "/work/coup-online", 1, true)).toBe("fade");
    expect(studyOpening("/work", "/work/coup-online", 3, true)).toBe("fade");
  });

  it("REQ-MOT-02 no opening for a move that is not into a study", () => {
    expect(studyOpening("/", "/work", 1, false)).toBeNull();
    expect(studyOpening("/work/coup-online", "/work", 1, false)).toBeNull();
    expect(
      studyOpening("/work/coup-online", "/work/coup-online#results", 1, false),
    ).toBeNull();
    expect(studyOpening("/", "/work/unknown", 1, false)).toBeNull();
  });
});

describe("navTypes", () => {
  it("REQ-MOT-01 a move between pages carries its direction alone", () => {
    expect(navTypes("/", "/work", LIVE)).toEqual(["nav-forward"]);
    expect(navTypes("/contact", "/about", LIVE)).toEqual(["nav-back"]);
  });

  it("REQ-MOT-01 a move that stays on the page or touches a path the site does not list carries no type", () => {
    expect(navTypes("/", "/#about", LIVE)).toEqual([]);
    expect(navTypes("/work", "/work", LIVE)).toEqual([]);
    expect(navTypes("/nothing-here", "/work", LIVE)).toEqual([]);
  });

  it("REQ-MOT-02 a study opened from a home row on a live tier re-forms, so neither its title nor its frame morphs", () => {
    expect(navTypes("/", "/work/coup-online", LIVE)).toEqual([
      "nav-forward",
      "reform-coup-online",
    ]);
    expect(navTypes("/", "/work/archelab", { tier: 2, calm: false })).toEqual([
      "nav-forward",
      "reform-archelab",
    ]);
  });

  it("REQ-MOT-02 a study opened from /work, from another study or on tier 3 opens with its own morph type", () => {
    expect(navTypes("/work", "/work/coup-online", LIVE)).toEqual([
      "nav-forward",
      "open-coup-online",
    ]);
    expect(navTypes("/", "/work/making-of", { tier: 3, calm: false })).toEqual([
      "nav-forward",
      "open-making-of",
    ]);
    expect(navTypes("/work/archelab", "/work/coup-online", LIVE)).toEqual([
      "nav-back",
      "open-coup-online",
    ]);
  });

  it("REQ-MOT-02 leaving a study for a page closes it with its own type, so its title can morph back", () => {
    expect(navTypes("/work/coup-online", "/work", LIVE)).toEqual([
      "nav-back",
      "close-coup-online",
    ]);
    expect(navTypes("/work/archelab", "/", LIVE)).toEqual([
      "nav-back",
      "close-archelab",
    ]);
    expect(navTypes("/work/archelab", "/nothing-here", LIVE)).toEqual([]);
  });

  it("REQ-MOT-01 REQ-MOT-02 REQ-A11Y-03 REQ-A11Y-04 in calm only the direction goes: no re-form, no morph, the stylesheet fades it", () => {
    const calm = { tier: 1, calm: true } as const;
    expect(navTypes("/", "/work/coup-online", calm)).toEqual(["nav-forward"]);
    expect(navTypes("/work", "/work/coup-online", calm)).toEqual([
      "nav-forward",
    ]);
    expect(navTypes("/work/coup-online", "/work", calm)).toEqual(["nav-back"]);
  });
});

describe("the names and classes the pages use", () => {
  it("REQ-MOT-01 the study order here is the site's study order", () => {
    expect(
      [...STUDY_ORDER],
      "STUDY_ORDER in src/lib/nav-direction.ts lists the studies of src/content/index.ts, in its order",
    ).toEqual([...studySlugs]);
  });

  it("REQ-MOT-01 REQ-MOT-07 a page's content slides by the move's type, crossfades for a move with none, and animates nothing for a move from the menu", () => {
    expect(PAGE_MOVES).toEqual({
      "nav-forward": "nav-forward",
      "nav-back": "nav-back",
      menu: "none",
      default: "nav-fade",
    });
    expect(MENU_MOVE).toEqual(["menu"]);
  });

  it("REQ-MOT-02 every study and part has its own name, shared only for that study's open and close types", () => {
    const names = STUDY_ORDER.flatMap((slug) => [
      studyMorph(slug, "title").name,
      studyMorph(slug, "picture").name,
    ]);
    expect(new Set(names).size).toBe(names.length);

    expect(studyMorph("coup-online", "title")).toEqual({
      name: "study-title-coup-online",
      share: {
        "open-coup-online": "morph",
        "close-coup-online": "morph",
        default: "none",
      },
      default: "none",
    });
    expect(studyMorph("archelab", "picture").share).toEqual({
      "open-archelab": "morph morph-picture",
      "close-archelab": "morph morph-picture",
      default: "none",
    });
  });

  it("REQ-MOT-02 the tier counts as drawn only once its field or still is on screen", () => {
    expect(drawnTier({ tier: 1, ready: true })).toBe(1);
    expect(drawnTier({ tier: 2, ready: false })).toBeNull();
    expect(drawnTier({ tier: null, ready: false })).toBeNull();
  });
});

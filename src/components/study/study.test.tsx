import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getStudy, studies, studyHref, studyNumber } from "@/content";
import { isMarker } from "@/content/markers";
import { pages, studyPage } from "@/content/pages";
import type {
  FullStudy as FullContent,
  ShortStudy as ShortContent,
  Study,
} from "@/content/types";
import { studyInProgress } from "@/content/unfinished.fixture";
import type { EngineEvent } from "@/engine/types";
import { tierStore } from "@/lib/tier-store";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import { DotJoined } from "./dot-joined";
import { FrameStill } from "./frame-still";
import { FullStudy, PART_IDS } from "./full-study";
import { ShortCard } from "./short-card";
import { ShortStudy } from "./short-study";
import { CREDITS_ID } from "./study-credits";
import { StudyNeighbours } from "./study-neighbours";
import { StudyRow } from "./study-row";
import { STUDY_STILLS } from "./study-stills";

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

function allClasses(host: Element) {
  return [host, ...host.querySelectorAll("[class]")]
    .map((node) => node.getAttribute("class") ?? "")
    .join(" ");
}

/** The words a link says, its aria-hidden arrows left out. */
function linkName(link: Element | null | undefined) {
  return [...(link?.childNodes ?? [])]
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

const fullStudies = studies.filter(
  (study): study is FullContent => study.kind === "full",
);
const shortStudies = studies.filter(
  (study): study is ShortContent => study.kind === "short",
);

const { parts: PART_TITLES, shortParts: SHORT_PART_TITLES } = studyPage;

/** The levels of every heading, in page order. */
function headingLevels(host: Element) {
  return [...host.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((heading) =>
    Number(heading.tagName.slice(1)),
  );
}

function expectHeadingsInOrder(host: Element) {
  const levels = headingLevels(host);
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (const [index, level] of levels.entries()) {
    if (index > 0) {
      expect(level).toBeLessThanOrEqual((levels[index - 1] ?? 1) + 1);
    }
  }
}

/** The words a screen reader reads, everything aria-hidden left out. */
function spokenText(element: Element | null | undefined) {
  const copy = element?.cloneNode(true);
  if (!(copy instanceof Element)) return "";
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) {
    hidden.remove();
  }
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The dashed box that holds exactly this marker. */
function dashedBoxOf(host: Element, marker: string) {
  return [...host.querySelectorAll(".border-dashed")].find(
    (box) => box.textContent === marker,
  );
}

/** Coup Online with every part a marker can hide supplied, as samples. */
function drawnStudy(): FullContent {
  return {
    ...fullOf("coup-online"),
    screenshot: {
      src: "/work/sample.webp",
      alt: "A sample picture",
      caption: "A sample caption.",
      width: 1600,
      height: 900,
      phone: { src: "/work/sample-phone.webp", width: 800, height: 450 },
    },
    diagram: {
      name: "How the sample works",
      boxes: [
        { title: "First box", line: "Its line." },
        { title: "Second box", line: "Its line.", via: "Sends", isKey: true },
        { title: "Third box", line: "Its line.", via: "Keeps" },
      ],
    },
    excerpt: {
      caption: "A sample excerpt.",
      path: "src/sample.ts",
      language: "TypeScript",
      code: "export const sample = 1;",
    },
    quotes: [
      {
        text: "Words a player wrote",
        who: "A player",
        permission: { grantedBy: "The player", date: "11 Nov 2026" },
      },
    ],
  };
}

function renderStudy(study: Study) {
  return render(
    study.kind === "full" ? (
      <FullStudy study={study} />
    ) : (
      <ShortStudy study={study} />
    ),
  );
}

describe("FullStudy", () => {
  it.each(fullStudies.map((study) => [study.slug, study] as const))(
    "REQ-CNT-03 %s shows the seven parts in order under their headings",
    (_slug, study) => {
      const host = render(<FullStudy study={study} />);
      expect(host.querySelector("h1")?.textContent).toBe(study.title);
      // The credits come after the parts and are not one of them.
      const headings = [...host.querySelectorAll("h2")].filter(
        (heading) => heading.closest("section")?.id !== CREDITS_ID,
      );
      expect(headings.map((heading) => heading.textContent)).toEqual(
        Object.values(PART_TITLES),
      );
      expect(headings.map((heading) => heading.closest("section")?.id)).toEqual(
        Object.values(PART_IDS),
      );
    },
  );

  it.each(fullStudies.map((study) => [study.slug, study] as const))(
    "REQ-A11Y-01 %s has one h1 and no heading level skipped",
    (_slug, study) => {
      expectHeadingsInOrder(render(<FullStudy study={study} />));
    },
  );

  it("REQ-A11Y-01 a study with every part supplied keeps its headings in order", () => {
    expectHeadingsInOrder(render(<FullStudy study={drawnStudy()} />));
  });

  it("REQ-CNT-03 the summary is the three lines under the title, the first in the text colour, under a heading for screen readers", () => {
    const study = fullOf("coup-online");
    const summary = render(<FullStudy study={study} />).querySelector(
      `#${PART_IDS.summary}`,
    );
    expect(summary?.querySelector("h2")?.className).toBe("sr-only");
    const lines = [...(summary?.querySelectorAll("p") ?? [])];
    expect(lines.map((line) => line.textContent)).toEqual([...study.summary]);
    expect(lines.map((line) => classesOf(line).includes("text-text"))).toEqual([
      true,
      false,
      false,
    ]);
    expect(lines.map((line) => classesOf(line).includes("text-muted"))).toEqual(
      [false, true, true],
    );
  });

  it.each(fullStudies.map((study) => [study.slug, study] as const))(
    "REQ-CNT-07 %s: the breadcrumb leads to Work, and the label carries the study's number and tag",
    (_slug, study) => {
      const host = render(<FullStudy study={study} />);
      const crumb = host.querySelector(
        `nav[aria-label="${studyPage.breadcrumb.name}"]`,
      );
      const work = crumb?.querySelector("a");
      expect(work?.getAttribute("href")).toBe("/work");
      expect(work?.textContent).toBe(studyPage.breadcrumb.work.label);
      const current = crumb?.querySelector('[aria-current="page"]');
      expect(current?.textContent).toBe(study.title);
      expect(current?.closest("a")).toBeNull();
      expect(host.querySelector("article p")?.textContent).toBe(
        `${studyPage.label.full} ${studyNumber(study.slug)} · ${study.tag}`,
      );
    },
  );

  it("REQ-CNT-03 REQ-CNT-05 the facts row shows Role, Built with, Live and Code, an address still to come as text", () => {
    // Built from parts, so this file holds no marker text for the release
    // check to count.
    const waiting = `[${"FILL"}: the live link]` as const;
    const study: FullContent = {
      ...fullOf("making-of"),
      links: {
        live: { label: "Live site", href: waiting },
        repo: { label: "Read the code", href: waiting },
      },
    };
    const facts = render(<FullStudy study={study} />).querySelector("dl");
    expect(
      [...(facts?.children ?? [])].map((fact) => [
        fact.querySelector("dt")?.textContent,
        fact.querySelector("dd")?.textContent,
        fact.querySelector("a"),
      ]),
    ).toEqual([
      [studyPage.facts.role, study.roleLine, null],
      [studyPage.facts.builtWith, study.listing.builtWith, null],
      [studyPage.facts.live, waiting, null],
      [studyPage.facts.code, waiting, null],
    ]);
  });

  it("REQ-CNT-03 a supplied address in the facts row is a link that reads as the address", () => {
    const study: FullContent = {
      ...fullOf("coup-online"),
      links: {
        live: { label: "Live site", href: "https://example.com/" },
        repo: { label: "Repository", href: "https://example.org/sample-code" },
      },
    };
    const links = [
      ...(render(<FullStudy study={study} />)
        .querySelector("dl")
        ?.querySelectorAll("a") ?? []),
    ];
    expect(
      links.map((link) => [link.getAttribute("href"), linkName(link)]),
    ).toEqual([
      ["https://example.com/", "example.com"],
      ["https://example.org/sample-code", "example.org/sample-code"],
    ]);
    for (const link of links) {
      expect(link.textContent?.endsWith("↗")).toBe(true);
      expect(classesOf(link)).toContain("py-3");
    }
    // A long address may break after each slash, before anywhere else.
    const breaks = links.map((link) =>
      [...link.querySelectorAll("wbr")].map((point) =>
        point.previousSibling?.textContent?.at(-1),
      ),
    );
    expect(breaks).toEqual([[], ["/"]]);
  });

  it("REQ-CNT-03 a study with no public repository says its code is on request, with no link", () => {
    for (const study of [fullOf("coup-online"), fullOf("archelab")]) {
      expect(study.links.repo).toBeUndefined();
      const facts = [
        ...(render(<FullStudy study={study} />).querySelector("dl")?.children ??
          []),
      ];
      const code = facts.at(-1);
      expect(
        facts.map((fact) => fact.querySelector("dt")?.textContent),
      ).toEqual([
        studyPage.facts.role,
        studyPage.facts.builtWith,
        studyPage.facts.live,
        studyPage.facts.code,
      ]);
      expect(code?.querySelector("dd")?.textContent).toBe(
        studyPage.facts.codeOnRequest,
      );
      expect(code?.querySelector("a")).toBeNull();
    }
  });

  it("REQ-CNT-05 a screenshot, diagram or excerpt still to come is a dashed box holding its marker, with no picture", () => {
    // Every study has all three supplied now, so the markers are samples.
    const study: FullContent = {
      ...fullOf("coup-online"),
      screenshot: `[${"FILL"}: the screenshot]`,
      diagram: `[${"FILL"}: the diagram]`,
      excerpt: `[${"FILL"}: the excerpt]`,
    };
    const host = render(<FullStudy study={study} />);
    for (const part of [study.screenshot, study.diagram, study.excerpt]) {
      if (typeof part !== "string") throw new Error("a sample is a marker");
      const box = dashedBoxOf(host, part);
      expect(box, part).toBeDefined();
      expect(box?.querySelector("img, figure, pre")).toBeNull();
    }
    expect(host.querySelector("img")).toBeNull();
  });

  it("REQ-CNT-03 a supplied screenshot is a framed picture with its alt text, its size and its caption", () => {
    const study = drawnStudy();
    const shot = study.screenshot;
    if (typeof shot === "string") throw new Error("the sample has a picture");
    const figure = render(<FullStudy study={study} />).querySelector("figure");
    const image = figure?.querySelector("img");
    expect(image?.getAttribute("src")).toBe(shot.src);
    expect(image?.getAttribute("alt")).toBe(shot.alt);
    expect(image?.getAttribute("width")).toBe(String(shot.width));
    expect(image?.getAttribute("height")).toBe(String(shot.height));
    // Lazy and at low priority, so it never holds back the text above it.
    expect(image?.getAttribute("loading")).toBe("lazy");
    expect(image?.getAttribute("fetchpriority")).toBe("low");
    const phone = image?.closest("picture")?.querySelector("source");
    expect(phone?.getAttribute("media")).toBe("(max-width: 639.98px)");
    expect(phone?.getAttribute("srcset")).toBe(shot.phone.src);
    expect(phone?.getAttribute("width")).toBe(String(shot.phone.width));
    expect(phone?.getAttribute("height")).toBe(String(shot.phone.height));
    expect(classesOf(image?.closest("picture")?.parentElement)).toEqual(
      expect.arrayContaining(["rounded-2xl", "border", "bg-surface"]),
    );
    const caption = figure?.querySelector("figcaption");
    expect(caption?.textContent).toBe(shot.caption);
    expect(classesOf(caption)).toEqual(
      expect.arrayContaining(["text-sm", "text-muted"]),
    );
  });

  it("REQ-CNT-03 the approach diagram is a group named for what it shows, its boxes joined in order by labelled arrows, the key box with a lavender border", () => {
    const study = drawnStudy();
    const diagram = study.diagram;
    if (typeof diagram === "string")
      throw new Error("the sample has a diagram");
    const group = render(<FullStudy study={study} />).querySelector(
      '[role="group"]',
    );
    expect(group?.getAttribute("aria-label")).toBe(diagram.name);
    expect(group?.closest(`#${PART_IDS.approach}`)).not.toBeNull();
    expect(
      [...(group?.querySelectorAll("ol > li") ?? [])].map(
        (box) => box.textContent,
      ),
    ).toEqual(
      diagram.boxes.map(
        (box) => `${"via" in box ? box.via : ""}${box.title}${box.line}`,
      ),
    );
    const arrows = [...(group?.querySelectorAll(".text-violet") ?? [])];
    expect(arrows.map((arrow) => arrow.textContent)).toEqual([
      "Sends",
      "Keeps",
    ]);
    for (const arrow of arrows) {
      expect(classesOf(arrow)).toEqual(
        expect.arrayContaining(["font-mono", "uppercase"]),
      );
      expect(arrow.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
    const keyBoxes = [...(group?.querySelectorAll("[data-key]") ?? [])];
    expect(keyBoxes.map((box) => box.textContent)).toEqual([
      "Second boxIts line.",
    ]);
    expect(classesOf(keyBoxes[0])).toEqual(
      expect.arrayContaining(["border-2", "border-glow"]),
    );
  });

  it("REQ-A11Y-01 the approach diagram becomes a row by its panel's own width, never the screen's", () => {
    const group = render(<FullStudy study={drawnStudy()} />).querySelector(
      '[role="group"]',
    );
    expect(classesOf(group)).toContain("@container");
    const list = group?.querySelector("ol") ?? null;
    expect(classesOf(list)).toEqual(
      expect.arrayContaining(["flex-col", "@min-[43rem]:flex-row"]),
    );
    if (list === null) throw new Error("the diagram has no list");
    for (const element of [list, ...list.querySelectorAll("*")]) {
      expect(
        classesOf(element).filter((name) =>
          /^(?:sm|md|lg|xl|2xl|max-[^:]+|min-[^:]+):/.test(name),
        ),
      ).toEqual([]);
    }
  });

  it("REQ-CNT-03 a code excerpt names its language and file, keeps its code as written and can be scrolled by keyboard", () => {
    const study = drawnStudy();
    const excerpt = study.excerpt;
    if (typeof excerpt === "string") throw new Error("the sample has code");
    const pre = render(<FullStudy study={study} />).querySelector("pre");
    expect(pre?.querySelector("code")?.textContent).toBe(excerpt.code);
    expect(pre?.getAttribute("tabindex")).toBe("0");
    expect(classesOf(pre)).toContain("overflow-x-auto");
    // A named stop, its ring drawn inside the panel that would clip it.
    expect(pre?.getAttribute("role")).toBe("region");
    expect(pre?.getAttribute("aria-label")).toBe(excerpt.path);
    expect(classesOf(pre)).toContain("focus-visible:-outline-offset-2");
    const figure = pre?.closest("figure");
    expect(figure?.textContent).toContain(
      `${excerpt.language} · ${excerpt.path}`,
    );
    expect(figure?.querySelector("figcaption")?.textContent).toBe(
      excerpt.caption,
    );
  });

  it("REQ-I18N-02 a code excerpt and its path read left to right on a right-to-left page", () => {
    const study = drawnStudy();
    const { excerpt } = study;
    if (typeof excerpt === "string") throw new Error("the sample has code");
    const figure = render(<FullStudy study={study} />)
      .querySelector("pre")
      ?.closest("figure");
    expect(
      [...(figure?.querySelectorAll('[dir="ltr"]') ?? [])].map(
        (part) => part.textContent,
      ),
    ).toEqual([excerpt.path, excerpt.code]);
  });

  it("REQ-CNT-03 REQ-CNT-05 results show each figure in Unbounded glow over its label and its source", () => {
    const study = fullOf("making-of");
    const host = render(<FullStudy study={study} />);
    const text = host.textContent ?? "";
    for (const row of study.results) {
      expect(text).toContain(row.label);
      expect(text).toContain(row.value);
      expect(text).toContain(`${studyPage.source}: ${row.source}`);
    }
    const cards = [
      ...(host.querySelector(`#${PART_IDS.results} dl`)?.children ?? []),
    ];
    expect(cards).toHaveLength(study.results.length);
    for (const card of cards) {
      const figure = card.querySelector("dd");
      expect(classesOf(figure)).toEqual(
        expect.arrayContaining(["order-1", "font-display", "text-glow"]),
      );
      expect(classesOf(card.querySelector("dt"))).toContain("order-2");
    }
  });

  it("REQ-CNT-06 a quote still to come shows as its marker, muted, with no quotation marks", () => {
    const quotes = `[${"FILL"}: a player quote with permission]` as const;
    const study: FullContent = { ...fullOf("coup-online"), quotes };
    const results = render(<FullStudy study={study} />).querySelector(
      `#${PART_IDS.results}`,
    );
    const marker = [...(results?.querySelectorAll("p") ?? [])].find(
      (node) => node.textContent === quotes,
    );
    expect(classesOf(marker)).toContain("text-muted");
    expect(results?.querySelector("blockquote, figure")).toBeNull();
    expect(results?.textContent).not.toMatch(/[“”]/);
  });

  it("REQ-CNT-06 a recorded quote shows in quotation marks with who said it, who allowed it and when", () => {
    const quote = render(<FullStudy study={drawnStudy()} />).querySelector(
      `#${PART_IDS.results} figure`,
    );
    expect(quote?.querySelector("blockquote")?.textContent).toBe(
      "“Words a player wrote”",
    );
    expect(
      [...(quote?.querySelectorAll("figcaption > span") ?? [])].map(
        (line) => line.textContent,
      ),
    ).toEqual(["A player", `${studyPage.permission} The player, 11 Nov 2026.`]);
  });

  it("REQ-CNT-12 ArcheLab says it is unofficial fan work before the first part, and shows only its own interface, never a picture before it is supplied", () => {
    const study = fullOf("archelab");
    if (!study.notice) throw new Error("ArcheLab has no notice");
    const host = render(<FullStudy study={study} />);
    const notice = [...host.querySelectorAll("p")].find(
      (node) => node.textContent === study.notice,
    );
    const firstPart = host.querySelector("h2");
    if (!notice || !firstPart) throw new Error("notice or parts missing");
    expect(
      notice.compareDocumentPosition(firstPart) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Supplied: the one picture is the site's own interface, under its own
    // name (REQ-HYG-05: no game art).
    if (typeof study.screenshot === "string") {
      throw new Error("ArcheLab's screenshot is supplied");
    }
    expect(
      [...host.querySelectorAll("img")].map((image) =>
        image.getAttribute("src"),
      ),
    ).toEqual([study.screenshot.src]);
    expect(study.screenshot.src.startsWith("/work/archelab")).toBe(true);
    // Before it was supplied, no picture at all.
    const waiting = render(
      <FullStudy
        study={{ ...study, screenshot: `[${"FILL"}: its own interface]` }}
      />,
    );
    expect(waiting.querySelector("img")).toBeNull();
  });
});

describe("the study page's other links (REQ-MOT-04)", () => {
  it("REQ-MOT-04 the breadcrumb's Work link draws the glow line over its underline, and the study contents draw it with no underline at rest", () => {
    const study = fullStudies[0];
    if (study === undefined) throw new Error("No full study");
    const host = render(<FullStudy study={study} />);
    const crumb = host.querySelector(
      `nav[aria-label="${studyPage.breadcrumb.name}"] a`,
    );
    expect(classesOf(crumb)).toEqual(
      expect.arrayContaining(["group/link", "active:text-paper"]),
    );
    expect(classesOf(crumb)).not.toContain("underline");
    expect(
      classesOf(crumb?.querySelector('[data-part="link-words"]')),
    ).toContain("[--line-rest:100%]");
    expect(
      classesOf(crumb?.querySelector('[data-part="link-line"]')),
    ).toContain("group-hover/link:[--line-draw:100%]");

    const contents = [
      ...host.querySelectorAll("nav[aria-labelledby] ol > li > a"),
    ];
    expect(contents.length).toBeGreaterThan(0);
    for (const link of contents) {
      expect(classesOf(link)).toContain("group/link");
      expect(
        classesOf(link.querySelector('[data-part="link-words"]')),
      ).not.toContain("[--line-rest:100%]");
      expect(
        classesOf(link.querySelector('[data-part="link-line"]')),
      ).toContain("group-hover/link:[--line-draw:100%]");
    }
  });
});

describe("a full study's paragraphs (REQ-MOT-05)", () => {
  it.each(fullStudies.map((study) => [study.slug, study] as const))(
    "REQ-MOT-05 %s: each paragraph and sub-part of the problem, approach, hard part and what I would change rises on its own; the summary does not",
    (_slug, study) => {
      const host = render(<FullStudy study={study} />);
      const partIds = [
        PART_IDS.problem,
        PART_IDS.approach,
        PART_IDS.hardPart,
        PART_IDS.wouldChange,
      ];
      for (const id of partIds) {
        const body = host.querySelector(`#${id} > div`);
        const paragraphs = [...(body?.querySelectorAll(":scope > p") ?? [])];
        expect(paragraphs.length, id).toBeGreaterThan(0);
        for (const paragraph of paragraphs) {
          expect(paragraph.hasAttribute("data-reveal"), id).toBe(true);
        }
      }
      expect(
        host.querySelectorAll(`#${PART_IDS.problem} > div > div[data-reveal]`),
      ).toHaveLength(2);
      expect(
        host.querySelectorAll(`#${PART_IDS.summary} [data-reveal]`),
      ).toHaveLength(0);
    },
  );
});

describe("StudyContents", () => {
  it.each(fullStudies.map((study) => [study.slug, study] as const))(
    "REQ-CNT-03 %s: In this study lists the seven parts as plain links in the static HTML, each to its part",
    (_slug, study) => {
      const host = render(<FullStudy study={study} />);
      const nav = host.querySelector("nav[aria-labelledby]");
      const label = host.querySelector(
        `#${nav?.getAttribute("aria-labelledby")}`,
      );
      expect(label?.textContent).toBe(studyPage.contents);
      const links = [...(nav?.querySelectorAll("ol > li > a") ?? [])];
      expect(links.map((link) => link.textContent)).toEqual(
        Object.values(PART_TITLES).map(
          (title, index) => `${index + 1}. ${title}`,
        ),
      );
      for (const link of links) {
        const target = host.querySelector(link.getAttribute("href") ?? "");
        expect(target?.tagName).toBe("SECTION");
        expect(link.hasAttribute("aria-current")).toBe(false);
        expect(classesOf(link)).toContain("min-h-11");
      }
      expect(classesOf(nav)).toEqual(
        expect.arrayContaining(["lg:sticky", "lg:self-start"]),
      );
    },
  );

  describe("in a browser", () => {
    const study = fullOf("coup-online");
    const ids = Object.values(PART_IDS);
    let container: HTMLDivElement;
    let root: Root;
    let frames: FrameRequestCallback[];

    function linkTo(id: string) {
      return container.querySelector(`nav a[href="#${id}"]`);
    }

    function marked() {
      return [
        ...container.querySelectorAll('nav a[aria-current="location"]'),
      ].map((link) => link.getAttribute("href"));
    }

    /** Lays the parts out, each at its top, then scrolls once. */
    async function scrolled(tops: (index: number) => number) {
      ids.forEach((id, index) => {
        const section = container.querySelector(`#${id}`);
        if (!section) throw new Error(`no ${id}`);
        const top = tops(index);
        section.getBoundingClientRect = () => ({ top }) as DOMRect;
      });
      await act(async () => {
        window.dispatchEvent(new Event("scroll"));
        for (const run of frames.splice(0)) run(0);
      });
    }

    beforeEach(async () => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.stubGlobal("innerHeight", 1000);
      frames = [];
      vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
        frames.push(run);
        return frames.length;
      });
      vi.stubGlobal("cancelAnimationFrame", vi.fn());
      container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      await act(async () => {
        root.render(<FullStudy study={study} />);
      });
    });

    afterEach(async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      vi.unstubAllGlobals();
    });

    it("REQ-CNT-03 marks the part being read in glow, one at a time", async () => {
      await scrolled((index) => (index - 2) * 600);
      expect(marked()).toEqual([`#${PART_IDS.approach}`]);
      const current = linkTo(PART_IDS.approach);
      // The underline shows in a contrast theme alone, which drops the glow.
      expect(classesOf(current)).toEqual(
        expect.arrayContaining(["text-glow", "forced-colors:underline"]),
      );
      expect(classesOf(linkTo(PART_IDS.problem))).not.toContain(
        "forced-colors:underline",
      );
      await scrolled((index) => (index - 1) * 600);
      expect(marked()).toEqual([`#${PART_IDS.problem}`]);
    });

    it("REQ-CNT-03 above every part the summary is marked as next; a jump past them all marks the last, and a jump back the summary", async () => {
      await scrolled((index) => 500 + index * 600);
      expect(marked()).toEqual([`#${PART_IDS.summary}`]);
      await scrolled((index) => -9000 + index * 600);
      expect(marked()).toEqual([`#${PART_IDS.links}`]);
      await scrolled((index) => 500 + index * 600);
      expect(marked()).toEqual([`#${PART_IDS.summary}`]);
    });

    it("REQ-SCR-04 stops listening when the page goes", async () => {
      const remove = vi.spyOn(window, "removeEventListener");
      await act(async () => {
        root.unmount();
      });
      const gone = remove.mock.calls.map(([type]) => type);
      expect(gone).toEqual(expect.arrayContaining(["scroll", "resize"]));
      remove.mockRestore();
      root = createRoot(container);
    });
  });
});

describe("a study's credits", () => {
  it("REQ-CNT-03 the making-of names the sky's two sources, each with its author and licence, after the seven parts and outside the list of them", () => {
    const { credits } = fullOf("making-of");
    if (credits === undefined) throw new Error("the making-of has credits");
    const host = render(<FullStudy study={fullOf("making-of")} />);
    const part = host.querySelector("#credits");
    expect(part?.previousElementSibling?.id).toBe(PART_IDS.links);
    expect(part?.querySelector("h2")?.textContent).toBe("Credits");
    expect(
      [...(part?.querySelectorAll("p") ?? [])].map((line) => spokenText(line)),
    ).toEqual([
      "The sky in the contact chapter is drawn from two open sources.",
      "The stars are an extract of the HYG database v4.4 by David Nash, licensed under CC BY-SA 4.0. The extract is shared under the same licence.",
      "The constellation lines are ConstellationLines.dat by Marc van der Sluys, licensed under CC BY 4.0, changed into pairs of stars for this site.",
    ]);
    expect(
      [...(part?.querySelectorAll("a") ?? [])].map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual([
      "https://codeberg.org/astronexus/hyg",
      "https://creativecommons.org/licenses/by-sa/4.0/",
      "https://github.com/MarcvdSluys/ConstellationLines",
      "https://creativecommons.org/licenses/by/4.0/",
    ]);
    expect(
      [...host.querySelectorAll('a[href^="#"]')].map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(Object.values(PART_IDS).map((id) => `#${id}`));
    expectHeadingsInOrder(host);
  });

  it("REQ-CNT-03 a study that draws on no such source has no credits part", () => {
    for (const slug of ["coup-online", "archelab"] as const) {
      expect(
        render(<FullStudy study={fullOf(slug)} />).querySelector("#credits"),
      ).toBeNull();
    }
  });
});

describe("a study's addresses", () => {
  it("REQ-A11Y-02 the facts row draws an address as running text, so its arrow follows the last word, in a target 44 px tall", () => {
    const host = render(<FullStudy study={fullOf("making-of")} />);
    const links = [...host.querySelectorAll("dl dd a")];
    expect(links.length).toBeGreaterThan(1);
    for (const link of links) {
      expect(classesOf(link)).toEqual(
        expect.arrayContaining(["inline-block", "py-3", "-my-3"]),
      );
      expect(classesOf(link)).not.toContain("inline-flex");
    }
  });
});

describe("ShortStudy", () => {
  // The made-up study in progress has no links, which no real one may do now.
  it.each(
    [...shortStudies, studyInProgress].map((study): [string, ShortContent] => [
      study.title,
      study,
    ]),
  )(
    "REQ-CNT-04 %s shows what, why, stack and links under their headings, Links only when there is one",
    (_title, study) => {
      const host = render(<ShortStudy study={study} />);
      expect(host.querySelector("h1")?.textContent).toBe(study.title);
      const { what, why, stack, links } = SHORT_PART_TITLES;
      expect(
        [...host.querySelectorAll("h2")].map((heading) => heading.textContent),
      ).toEqual(
        study.links.length > 0 ? [what, why, stack, links] : [what, why, stack],
      );
      expect(host.querySelector("#links") !== null).toBe(
        study.links.length > 0,
      );
      expect(host.textContent).toContain(study.what);
      expect(host.textContent).toContain(study.why);
      expect(host.textContent).toContain(study.stack.join(" · "));
      expectHeadingsInOrder(host);
    },
  );

  it.each(shortStudies.map((study) => [study.slug, study] as const))(
    "REQ-CNT-07 %s: the breadcrumb leads to Work, and the label carries the study's number and tag",
    (_slug, study) => {
      const host = render(<ShortStudy study={study} />);
      expect(
        host
          .querySelector(`nav[aria-label="${studyPage.breadcrumb.name}"] a`)
          ?.getAttribute("href"),
      ).toBe("/work");
      expect(host.querySelector("article p")?.textContent).toBe(
        `${studyPage.label.short} ${studyNumber(study.slug)} · ${study.tag}`,
      );
    },
  );

  it("REQ-CNT-04 a study in progress with nothing public yet shows no links; a shipped one shows each of its own", () => {
    const unfinished = render(<ShortStudy study={studyInProgress} />);
    expect(unfinished.querySelector("article a")).toBeNull();
    for (const study of shortStudies) {
      expect(
        [
          ...render(<ShortStudy study={study} />).querySelectorAll("#links a"),
        ].map((link) => link.getAttribute("href")),
      ).toEqual(study.links.map((link) => link.href));
    }
  });

  it("REQ-CNT-04 a study in progress is marked, in violet with an open circle, with its status; a shipped one is not", () => {
    const host = render(<ShortStudy study={studyInProgress} />);
    const badge = [...host.querySelectorAll("article span")].find(
      (node) => node.textContent === studyPage.inProgress,
    );
    expect(classesOf(badge)).toContain("text-violet");
    expect(badge?.querySelector('span[aria-hidden="true"]')).not.toBeNull();
    expect(host.textContent).toContain(studyInProgress.status);
    for (const study of shortStudies.filter(({ inProgress }) => !inProgress)) {
      expect(render(<ShortStudy study={study} />).textContent).not.toContain(
        studyPage.inProgress,
      );
    }
  });

  it("REQ-CNT-04 the previous and next cards sit after the article, outside the one screen it must fit", () => {
    const host = render(<ShortStudy study={shortOf("t7sen-url")} />);
    const more = host.querySelector(`nav[aria-label="${studyPage.more.name}"]`);
    const article = host.querySelector("article");
    if (more === null || article === null) {
      throw new Error("the page has no article or no study cards");
    }
    expect(more.closest("article")).toBeNull();
    expect(
      article.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });
});

describe("previous and next studies", () => {
  it("REQ-CNT-07 every study page leads to the studies before and after it in the study order", () => {
    for (const [index, study] of studies.entries()) {
      const nav = renderStudy(study).querySelector(
        `nav[aria-label="${studyPage.more.name}"]`,
      );
      const previous = studies[index - 1];
      const next = studies[index + 1];
      expect(
        [...(nav?.querySelectorAll("a") ?? [])].map((card) => [
          card.getAttribute("rel"),
          card.getAttribute("href"),
        ]),
      ).toEqual([
        ...(previous ? [["prev", studyHref(previous.slug)]] : []),
        ...(next ? [["next", studyHref(next.slug)]] : []),
      ]);
    }
  });

  it("REQ-CNT-07 a card says Previous or Next in mono over the title, its arrow pointing out and hidden from screen readers", () => {
    const nav = render(
      <FullStudy study={fullOf("coup-online")} />,
    ).querySelector(`nav[aria-label="${studyPage.more.name}"]`);
    const [previous, next] = [...(nav?.querySelectorAll("a") ?? [])];
    expect(spokenText(previous)).toBe(
      `${studyPage.more.previous} ${fullOf("making-of").title}`,
    );
    expect(spokenText(next)).toBe(
      `${studyPage.more.next} ${fullOf("archelab").title}`,
    );
    for (const [card, arrow] of [
      [previous, "←"],
      [next, "→"],
    ] as const) {
      const mark = [
        ...(card?.querySelectorAll('[aria-hidden="true"]') ?? []),
      ].filter((node) => node.textContent === arrow);
      expect(mark).toHaveLength(1);
      expect(classesOf(mark[0])).toEqual(
        expect.arrayContaining(["text-glow", "rtl:-scale-x-100"]),
      );
    }
    expect(classesOf(next)).toContain("text-end");
  });

  it("REQ-CNT-07 the first study's lone next card keeps to the end column", () => {
    const cards = [
      ...(render(<FullStudy study={fullOf("making-of")} />)
        .querySelector(`nav[aria-label="${studyPage.more.name}"]`)
        ?.querySelectorAll("a") ?? []),
    ];
    expect(cards).toHaveLength(1);
    expect(classesOf(cards[0])).toContain("sm:col-start-2");
  });
});

describe("study page links", () => {
  it("REQ-CNT-05 an address not supplied yet stays visible text, never a link", () => {
    for (const study of studies) {
      const host = renderStudy(study);
      for (const anchor of host.querySelectorAll("a")) {
        expect(isMarker(anchor.getAttribute("href") ?? "")).toBe(false);
      }
      const links =
        study.kind === "full"
          ? [study.links.live, study.links.repo].filter((link) => !!link)
          : study.links;
      for (const link of links) {
        expect(host.textContent).toContain(link.label);
        if (isMarker(link.href)) expect(host.textContent).toContain(link.href);
      }
    }
    // Every address is supplied now, so a marker is a sample.
    const marker = `[${"FILL"}: the live address]` as const;
    const base = fullOf("coup-online");
    const host = render(
      <FullStudy
        study={{
          ...base,
          links: { ...base.links, live: { label: "Live site", href: marker } },
        }}
      />,
    );
    expect(host.textContent).toContain(`Live site ${marker}`);
    for (const anchor of host.querySelectorAll("a")) {
      expect(isMarker(anchor.getAttribute("href") ?? "")).toBe(false);
    }
  });

  it("REQ-A11Y-01 with very large browser text the title, the long links, the next study's name and the excerpt's path wrap inside their own box", () => {
    const short = render(<ShortStudy study={shortOf("t7sen-url")} />);
    expect(classesOf(short.querySelector("h1"))).toContain("wrap-anywhere");
    for (const link of short.querySelectorAll('ul a[href^="https://"]')) {
      expect(classesOf(link)).toContain("wrap-anywhere");
    }
    expect(
      classesOf(short.querySelector('a[rel="next"] > span:last-child')),
    ).toContain("wrap-anywhere");
    const full = render(<FullStudy study={drawnStudy()} />);
    expect(classesOf(full.querySelector("h1"))).toContain("wrap-anywhere");
    expect(classesOf(full.querySelector('figure span[dir="ltr"]'))).toContain(
      "wrap-anywhere",
    );
  });

  it("REQ-CNT-04 links to other sites carry the up-right arrow", () => {
    const study = shortOf("t7sen-url");
    const anchors = [
      ...render(<ShortStudy study={study} />).querySelectorAll(
        'a[href^="https://"]',
      ),
    ];
    expect(anchors.length).toBe(study.links.length);
    for (const anchor of anchors) {
      expect(anchor.textContent?.endsWith("↗")).toBe(true);
    }
  });

  it("REQ-I18N-01 study pages use logical classes only", () => {
    const host = render(
      <>
        {studies.map((study) =>
          study.kind === "full" ? (
            <FullStudy key={study.slug} study={study} />
          ) : (
            <ShortStudy key={study.slug} study={study} />
          ),
        )}
        <FullStudy study={drawnStudy()} />
      </>,
    );
    expect(findPhysicalClasses(allClasses(host))).toEqual([]);
  });
});

const { readFull, readShort } = pages.home.work;

function fullOf(slug: string): FullContent {
  const study = getStudy(slug);
  if (study?.kind !== "full") throw new Error(`${slug} is not a full study`);
  return study;
}

function shortOf(slug: string): ShortContent {
  const study = getStudy(slug);
  if (study?.kind !== "short") throw new Error(`${slug} is not a short study`);
  return study;
}

describe("DotJoined", () => {
  it("REQ-A11Y-05 joins words with a middle dot for the eye only, keeping the spaces", () => {
    const host = render(
      <p>
        <DotJoined parts={["Next.js 16", "React 19", "Tailwind 4"]} />
      </p>,
    );
    expect(host.textContent).toBe("Next.js 16 · React 19 · Tailwind 4");
    const dots = [...host.querySelectorAll("span")];
    expect(dots).toHaveLength(2);
    for (const dot of dots) {
      expect(dot.getAttribute("aria-hidden")).toBe("true");
      expect(dot.textContent).toBe("·");
    }
  });
});

describe("StudyRow", () => {
  it.each(fullStudies.map((study) => [study.slug, study] as const))(
    "REQ-SCR-01 REQ-CNT-07 %s: its frame first, then the number and kind, the title, the line, the stack, the figures and the study link",
    (_slug, study) => {
      const article = render(
        <StudyRow study={study} readLabel={readFull} />,
      ).querySelector("article");
      const [frame, details] = [...(article?.children ?? [])];
      expect(frame?.getAttribute("data-stage")).toBe("frame");
      expect(frame?.getAttribute("aria-hidden")).toBe("true");
      expect(details?.querySelector("p")?.textContent).toBe(
        `${studyNumber(study.slug)} · ${study.listing.kind}`,
      );
      const title = details?.querySelector("h3");
      expect(title?.textContent).toBe(study.title);
      expect(article?.getAttribute("aria-labelledby")).toBe(title?.id);
      expect(details?.textContent).toContain(study.listing.line);
      expect(
        [...(details?.querySelectorAll("ul > li") ?? [])].map(
          (chip) => chip.textContent,
        ),
      ).toEqual([...study.listing.stack]);
      // A figure that counts up holds its value in a hidden copy as well, so
      // the figure is read as a screen reader reads it (REQ-MOT-06).
      expect(
        [...(details?.querySelectorAll("dl > div") ?? [])].map((metric) => [
          metric.querySelector("dt")?.textContent,
          spokenText(metric.querySelector("dd")),
        ]),
      ).toEqual(study.listing.metrics.map((row) => [row.label, row.value]));
      const read = details?.querySelector(`a[href="${studyHref(study.slug)}"]`);
      // Three rows show the same words, so each link's name goes on with its
      // study, for assistive technology alone.
      expect(read?.getAttribute("aria-label")).toBe(
        `${readFull}, ${study.title}`,
      );
      expect(read?.querySelector(".sr-only")).toBeNull();
      expect(classesOf(read)).toContain("min-h-11");
    },
  );

  it("REQ-SCR-01 the frame is open, with no picture, in the static HTML, so the field shows inside it", () => {
    const frame = render(
      <StudyRow study={fullOf("making-of")} readLabel={readFull} />,
    ).querySelector('[data-stage="frame"]');
    expect(frame?.querySelector("img")).toBeNull();
    expect(classesOf(frame).filter((name) => name.startsWith("bg-"))).toEqual(
      [],
    );
    expect(frame?.textContent).toBe("");
  });

  it("REQ-CNT-05 a second link not supplied yet stays text after its label, never a link", () => {
    for (const study of fullStudies) {
      const host = render(<StudyRow study={study} readLabel={readFull} />);
      const secondary = study.listing.secondary;
      for (const anchor of host.querySelectorAll("a")) {
        expect(isMarker(anchor.getAttribute("href") ?? "")).toBe(false);
      }
      if (secondary !== undefined && isMarker(secondary.href)) {
        expect(host.textContent).toContain(
          `${secondary.label} ${secondary.href}`,
        );
      }
    }
    // Every second link is supplied now, so a marker is a sample.
    const marker = `[${"FILL"}: the repository]` as const;
    const base = fullOf("coup-online");
    const study: FullContent = {
      ...base,
      listing: { ...base.listing, secondary: { label: "Repo", href: marker } },
    };
    const host = render(<StudyRow study={study} readLabel={readFull} />);
    expect(host.textContent).toContain(`Repo ${marker}`);
    for (const anchor of host.querySelectorAll("a")) {
      expect(isMarker(anchor.getAttribute("href") ?? "")).toBe(false);
    }
  });

  it("REQ-CNT-06 a quote that is still a marker shows as the marker, muted, with no quotation marks", () => {
    const quote = `[${"FILL"}: a player quote with permission]` as const;
    const base = fullOf("archelab");
    const study: FullContent = {
      ...base,
      listing: { ...base.listing, quote },
    };
    const host = render(<StudyRow study={study} readLabel={readFull} />);
    const panel = [...host.querySelectorAll("p")].find(
      (node) => node.textContent === quote,
    );
    expect(panel).toBeDefined();
    expect(classesOf(panel)).toContain("text-muted");
    expect(host.querySelector("blockquote, figure")).toBeNull();
    expect(host.textContent).not.toMatch(/[“”]/);
  });

  it("REQ-CNT-06 a recorded quote shows in quotation marks with who said it", () => {
    const base = fullOf("archelab");
    const study: FullContent = {
      ...base,
      listing: {
        ...base.listing,
        quote: {
          text: "Words a player wrote",
          who: "A player",
          permission: { grantedBy: "A player", date: "11 Nov 2026" },
        },
      },
    };
    const host = render(<StudyRow study={study} readLabel={readFull} />);
    expect(host.querySelector("blockquote")?.textContent).toBe(
      "“Words a player wrote”",
    );
    expect(host.querySelector("figcaption")?.textContent).toBe("A player");
  });
});

describe("ShortCard", () => {
  it.each(shortStudies.map((study) => [study.slug, study] as const))(
    "REQ-CNT-04 %s: a framed card with its title, kind badge, line, stack and study link",
    (_slug, study) => {
      const card = render(
        <ShortCard study={study} readLabel={readShort} />,
      ).querySelector("article");
      const title = card?.querySelector("h3");
      expect(title?.textContent).toBe(study.title);
      expect(card?.getAttribute("aria-labelledby")).toBe(title?.id);
      expect(card?.textContent).toContain(study.listing.kind);
      expect(card?.textContent).toContain(study.listing.line);
      expect(card?.textContent).toContain(study.listing.stack.join(" · "));
      const read = card?.querySelector(`a[href="${studyHref(study.slug)}"]`);
      // Both labels sit in the words' box, which carries the underline from
      // 640 px and none on a phone, where the row is the target.
      const words = read?.querySelector('[data-part="link-words"]');
      expect(classesOf(words)).toEqual(
        expect.arrayContaining([
          "[--line-rest:100%]",
          "max-sm:[--line-rest:0%]",
        ]),
      );
      expect(classesOf(read)).not.toContain("underline");
      const line = words?.querySelector('[data-part="link-line"]');
      const [wide, phone] = [...(line?.children ?? [])];
      expect(wide?.textContent).toBe(readShort);
      expect(classesOf(wide)).toContain("max-sm:hidden");
      expect(phone?.textContent).toBe(study.listing.studyLabel);
      expect(classesOf(phone)).toContain("sm:hidden");
      expect(card?.querySelector('[data-stage="frame"]')).toBeNull();
    },
  );

  it("REQ-CNT-04 a study in progress says so in its badge and phone label, in violet with an open circle; t7sen-url's are plain", () => {
    const inProgress = render(
      <ShortCard study={studyInProgress} readLabel={readShort} />,
    );
    const badge = [...inProgress.querySelectorAll("span")].find(
      (node) =>
        node.textContent === "In progress" && node.querySelector("span"),
    );
    expect(classesOf(badge)).toContain("text-violet");
    // The badge is hidden on a phone, so there this label is the only mark.
    const phone = inProgress.querySelector(
      '[data-part="link-line"] .sm\\:hidden',
    );
    expect(phone?.textContent).toBe(studyInProgress.listing.studyLabel);
    expect(phone?.querySelector(".text-violet") ?? phone).toSatisfy(
      (node: Element) => classesOf(node).includes("text-violet"),
    );
    const plain = render(
      <ShortCard study={shortOf("t7sen-url")} readLabel={readShort} />,
    );
    expect(plain.textContent).not.toContain("In progress");
    expect(
      [...plain.querySelectorAll(".text-violet")].map(
        (node) => node.textContent,
      ),
    ).toEqual([]);
  });

  it("REQ-CNT-04 t7sen-url shows Repo beside its study link, an address on record, hidden on the phone's compact row", () => {
    const study = shortOf("t7sen-url");
    const repo = study.listing.secondary;
    if (repo === undefined) throw new Error("t7sen-url has no repo link");
    const link = render(
      <ShortCard study={study} readLabel={readShort} />,
    ).querySelector(`a[href="${repo.href}"]`);
    expect(linkName(link)).toBe(repo.label);
    expect(link?.textContent?.endsWith("↗")).toBe(true);
    expect(classesOf(link)).toEqual(
      expect.arrayContaining(["max-sm:hidden", "min-h-11"]),
    );
  });

  it("REQ-A11Y-01 the study link's name carries the title and the words shown at each width (WCAG 2.5.3)", () => {
    for (const study of shortStudies) {
      const read = render(
        <ShortCard study={study} readLabel={readShort} />,
      ).querySelector(`a[href="${studyHref(study.slug)}"]`);
      const name = read?.getAttribute("aria-label") ?? "";
      expect(name.startsWith(`${readShort}, ${study.title}`)).toBe(true);
      expect(name.toLowerCase()).toContain(readShort.toLowerCase());
      expect(name.toLowerCase()).toContain(
        study.listing.studyLabel.toLowerCase(),
      );
    }
    expect(
      render(<ShortCard study={studyInProgress} readLabel={readShort} />)
        .querySelector('a[href^="/work/"]')
        ?.getAttribute("aria-label"),
    ).toBe(`${readShort}, ${studyInProgress.title}, in progress`);
    expect(
      render(<ShortCard study={shortOf("t7sen-url")} readLabel={readShort} />)
        .querySelector('a[href^="/work/"]')
        ?.getAttribute("aria-label"),
    ).toBe(`${readShort}, t7sen-url`);
  });

  it("REQ-NAV-01 on a phone the whole row is the study link, at least 44 px tall", () => {
    const host = render(
      <ShortCard study={shortOf("t7sen-url")} readLabel={readShort} />,
    );
    const card = host.querySelector("article");
    const read = card?.querySelector('a[href^="/work/"]');
    expect(classesOf(card)).toEqual(
      expect.arrayContaining(["relative", "max-sm:min-h-14"]),
    );
    expect(classesOf(read)).toEqual(
      expect.arrayContaining([
        "min-h-11",
        "max-sm:after:absolute",
        "max-sm:after:inset-0",
      ]),
    );
  });
});

describe("hover and focus on rows and cards", () => {
  function rowOf(slug: string) {
    return render(
      <StudyRow study={fullOf(slug)} readLabel={readFull} />,
    ).querySelector("article");
  }

  it("REQ-MOT-04 a home study row lights its frame and lifts its details 4 px on hover and on focus inside it, and a press settles it", () => {
    const article = rowOf("making-of");
    const [, details] = [...(article?.children ?? [])];
    const classes = classesOf(article);

    expect(classes).toEqual(
      expect.arrayContaining([
        "group/row",
        "hover:[&>[data-stage=frame]]:border-glow/55",
        "has-focus-visible:[&>[data-stage=frame]]:border-glow/55",
        "has-[a:active]:[&>[data-stage=frame]]:border-glow/75",
        "hover:[&>[data-stage=frame]>div]:opacity-40",
      ]),
    );
    expect(
      classes.some((name) =>
        name.startsWith(
          "hover:[&>[data-stage=frame]]:shadow-[0_28px_60px_-34px",
        ),
      ),
    ).toBe(true);
    expect(classesOf(details)).toEqual(
      expect.arrayContaining([
        "group-hover/row:-translate-y-1",
        "group-has-focus-visible/row:-translate-y-1",
        "group-has-[a:active]/row:translate-y-0",
      ]),
    );
    // A lift is a translate, never a margin or a size: nothing round it
    // moves and every target keeps its size.
    const states = allClasses(article ?? document.body)
      .split(/\s+/)
      .filter((name) =>
        /(?:^|:)(?:hover|group-hover\/row|has-|group-has-)/.test(name),
      );
    expect(
      states.filter((name) =>
        /:-?(?:m[tbsexy]?|p[tbsexy]?|h|w|size)-/.test(name),
      ),
    ).toEqual([]);
  });

  it("REQ-MOT-04 the frame lifts 4 px with the details on every tier; tier 3's still brightens, and on tiers 1 and 2 a backdrop filter brightens the live shape behind the frame", () => {
    const classes = classesOf(rowOf("coup-online"));

    expect(classes).toEqual(
      expect.arrayContaining([
        "hover:[&>[data-stage=frame]]:-translate-y-1",
        "has-focus-visible:[&>[data-stage=frame]]:-translate-y-1",
        "has-[a:active]:[&>[data-stage=frame]]:translate-y-0",
        "hover:[&_[data-part=frame-still]]:brightness-145",
        "hover:[&_[data-part=frame-still]]:saturate-120",
        "hover:[&>[data-stage=frame]]:after:backdrop-brightness-145",
        "hover:[&>[data-stage=frame]]:after:backdrop-saturate-120",
        "has-focus-visible:[&>[data-stage=frame]]:after:backdrop-brightness-145",
        "[&>[data-stage=frame]:has([data-part=frame-still])]:after:hidden",
      ]),
    );
    // The screened glow is gone: a lifted frame would cut it off the field.
    expect(classes.join(" ")).not.toContain("mix-blend-screen");
    // The row itself never moves.
    expect(
      classes.filter((name) =>
        /^(?:hover|has-(?:\[[^\]]+\]|[^:]+)):-?translate/.test(name),
      ),
    ).toEqual([]);
  });

  it("REQ-A11Y-03 REQ-A11Y-04 calm mode and reduced motion keep the row's light and drop its lift", () => {
    const article = rowOf("archelab");
    const [, details] = [...(article?.children ?? [])];

    expect(classesOf(article)).toEqual(
      expect.arrayContaining([
        "calm:[&>[data-stage=frame]]:translate-none!",
        "motion-reduce:[&>[data-stage=frame]]:translate-none!",
      ]),
    );
    expect(classesOf(details)).toEqual(
      expect.arrayContaining([
        "calm:translate-none!",
        "motion-reduce:translate-none!",
      ]),
    );
  });

  it("REQ-MOT-04 a short card lifts 3 px with a glow border on hover and on focus inside it, and settles on a press", () => {
    const card = render(
      <ShortCard study={shortOf("t7sen-url")} readLabel={readShort} />,
    ).querySelector("article");

    expect(classesOf(card)).toEqual(
      expect.arrayContaining([
        "hover:-translate-y-[3px]",
        "hover:border-glow/45",
        "has-focus-visible:-translate-y-[3px]",
        "has-focus-visible:border-glow/45",
        "has-[a:active]:translate-y-0",
        "has-[a:active]:scale-[0.985]",
        "calm:translate-none!",
        "motion-reduce:scale-none!",
      ]),
    );
  });

  it("REQ-MOT-04 the previous and next cards lift 3 px; next's arrow nudges 4 px on and previous's 4 px back, both mirrored with the arrow", () => {
    const nav = render(<StudyNeighbours slug="coup-online" />).querySelector(
      "nav",
    );
    const previous = nav?.querySelector('a[rel="prev"]');
    const next = nav?.querySelector('a[rel="next"]');
    const arrowOf = (card: Element | null | undefined) =>
      card?.querySelector('[aria-hidden="true"]');

    for (const card of [previous, next]) {
      expect(classesOf(card)).toEqual(
        expect.arrayContaining([
          "group/card",
          "hover:-translate-y-[3px]",
          "focus-visible:-translate-y-[3px]",
          "active:scale-[0.985]",
          "calm:translate-none!",
        ]),
      );
      expect(classesOf(arrowOf(card))).toEqual(
        expect.arrayContaining([
          "rtl:-scale-x-100",
          "calm:transform-none!",
          "motion-reduce:transform-none!",
        ]),
      );
    }
    expect(classesOf(arrowOf(next))).toContain(
      "group-hover/card:transform-[translateX(4px)]",
    );
    expect(classesOf(arrowOf(previous))).toContain(
      "group-hover/card:transform-[translateX(-4px)]",
    );
    // The reveal moves the nav, never a card, so the two never meet.
    expect(nav?.hasAttribute("data-reveal")).toBe(true);
    expect(previous?.hasAttribute("data-reveal")).toBe(false);
  });

  it("REQ-MOT-06 a whole number in a row counts up; the static HTML holds the exact value, the only thing read aloud", () => {
    const values = [...(rowOf("coup-online")?.querySelectorAll("dd") ?? [])];

    expect(values).toHaveLength(2);
    for (const value of values) {
      expect(value.querySelector("[data-count-up]")).not.toBeNull();
    }
    expect(values.map((value) => spokenText(value))).toEqual([
      "6,713",
      "3,251",
    ]);
    // A figure written as words stays as it is.
    expect(rowOf("making-of")?.querySelector("[data-count-up]")).toBeNull();
  });
});

describe("study rows and cards", () => {
  it("REQ-I18N-01 use logical classes only", () => {
    const host = render(
      <>
        {fullStudies.map((study) => (
          <StudyRow key={study.slug} study={study} readLabel={readFull} />
        ))}
        {shortStudies.map((study) => (
          <ShortCard key={study.slug} study={study} readLabel={readShort} />
        ))}
      </>,
    );
    expect(findPhysicalClasses(allClasses(host))).toEqual([]);
  });
});

describe("FrameStill", () => {
  let container: HTMLDivElement;
  let root: Root;

  async function report(event: EngineEvent) {
    await act(async () => {
      tierStore.apply(event);
    });
  }

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<FrameStill slug="coup-online" />);
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    tierStore.reset();
    vi.unstubAllGlobals();
  });

  it("REQ-A11Y-03 every full study has a tier 3 still, named after its slug", () => {
    expect(Object.keys(STUDY_STILLS).sort()).toEqual(
      fullStudies.map((study) => study.slug).sort(),
    );
    for (const [slug, src] of Object.entries(STUDY_STILLS)) {
      expect(src).toBe(`/still/work-${slug}.webp`);
    }
  });

  it("REQ-A11Y-03 nothing before a tier is chosen, and nothing on tiers 1 and 2", async () => {
    expect(container.querySelector("img")).toBeNull();
    await report({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    await report({ type: "ready", tier: 1, particles: 1_000_000 });
    expect(container.querySelector("img")).toBeNull();
    await report({ type: "tierChosen", tier: 2, reason: "device-lost" });
    expect(container.querySelector("img")).toBeNull();
  });

  it("REQ-A11Y-03 REQ-A11Y-05 tier 3 shows the study's still as decoration, and a failed load removes it", async () => {
    await report({ type: "tierChosen", tier: 3, reason: "save-data" });
    const image = container.querySelector("img");
    expect(image?.getAttribute("src")).toBe(STUDY_STILLS["coup-online"]);
    expect(image?.getAttribute("alt")).toBe("");
    expect(image?.getAttribute("loading")).toBe("lazy");
    expect(classesOf(image)).toContain("opacity-0");

    await act(async () => {
      image?.dispatchEvent(new Event("load"));
    });
    expect(classesOf(container.querySelector("img"))).toContain("opacity-100");

    await act(async () => {
      container.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(container.querySelector("img")).toBeNull();
  });
});

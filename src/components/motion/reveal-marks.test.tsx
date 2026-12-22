import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ClosingPanel } from "@/components/pages/closing-panel";
import { DotFloor } from "@/components/pages/dot-floor";
import { ElsewhereList } from "@/components/pages/elsewhere-list";
import { MarkPanel } from "@/components/pages/mark-panel";
import { OfferCards } from "@/components/pages/offer-cards";
import { PrivacyContents } from "@/components/pages/privacy-contents";
import { SkillGroups } from "@/components/pages/skill-groups";
import { StudyContents } from "@/components/study/study-contents";
import { StudyDiagram } from "@/components/study/study-diagram";
import { StudyExcerpt } from "@/components/study/study-excerpt";
import { StudyFacts } from "@/components/study/study-facts";
import { StudyLinks } from "@/components/study/study-links";
import { StudyNeighbours } from "@/components/study/study-neighbours";
import { StudyPart } from "@/components/study/study-part";
import { StudyQuotes } from "@/components/study/study-quotes";
import { StudyResults } from "@/components/study/study-results";
import { getStudy } from "@/content";
import { about } from "@/content/about";
import { pages } from "@/content/pages";
import { privacy } from "@/content/privacy";
import { services } from "@/content/services";
import type { FullStudy } from "@/content/types";

import { readRevealItems } from "./page-reveals-session";
import { REVEAL_BLOCK, REVEAL_WAITING } from "./reveal-marks";

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

function blocks(host: Element) {
  return [...host.querySelectorAll(`[${REVEAL_BLOCK}]`)];
}

function coupOnline(): FullStudy {
  const study = getStudy("coup-online");
  if (study?.kind !== "full") throw new Error("coup-online is a full study");
  return study;
}

describe("the blocks a study page marks", () => {
  const study = coupOnline();

  it("REQ-MOT-05 each result card, each quote, the facts row, the diagram, the excerpt and the links rise as blocks", () => {
    const results = render(<StudyResults results={study.results} />);
    expect(blocks(results)).toEqual([
      ...(results.querySelector("dl")?.children ?? []),
    ]);
    expect(blocks(results)).toHaveLength(study.results.length);

    if (study.quotes === undefined) throw new Error("Coup Online has quotes");
    const quotes = render(<StudyQuotes quotes={study.quotes} />);
    expect(blocks(quotes)).toEqual([...quotes.querySelectorAll("li")]);

    const facts = render(<StudyFacts study={study} />);
    expect(blocks(facts).map((block) => block.tagName)).toEqual(["DL"]);

    const diagram = render(<StudyDiagram diagram={study.diagram} />);
    expect(blocks(diagram)).toEqual([diagram.querySelector('[role="group"]')]);

    const excerpt = render(<StudyExcerpt excerpt={study.excerpt} />);
    expect(blocks(excerpt)).toEqual([excerpt.querySelector("figure")]);

    const links = render(<StudyLinks links={[study.links.live]} />);
    expect(blocks(links).map((block) => block.tagName)).toEqual(["UL"]);
  });

  it("REQ-MOT-05 the list of parts and the previous and next pair rise whole, marked on their navs", () => {
    const contents = render(
      <StudyContents label="In this study" parts={[{ id: "a", title: "A" }]} />,
    );
    expect(blocks(contents).map((block) => block.tagName)).toEqual(["NAV"]);

    const neighbours = render(<StudyNeighbours slug="coup-online" />);
    expect(blocks(neighbours).map((block) => block.tagName)).toEqual(["NAV"]);
    // The cards inside lift on hover: the reveal's transform stays off them.
    expect(neighbours.querySelector(`a[${REVEAL_BLOCK}]`)).toBeNull();
  });

  it("REQ-MOT-05 a full part leaves its title to rise word by word; a compact part rises whole, its small title with it", () => {
    const fullPart = render(
      <StudyPart id="problem" title="Problem and role">
        <p>Words</p>
      </StudyPart>,
    );
    expect(blocks(fullPart)).toHaveLength(0);
    const items = readRevealItems(fullPart, () => ({ top: 0, isShown: true }));
    expect(items.map(({ element, kind }) => [element.tagName, kind])).toEqual([
      ["H2", "title"],
    ]);

    const compact = render(
      <StudyPart id="what" title="What it is" variant="compact">
        <p>Words</p>
      </StudyPart>,
    );
    expect(blocks(compact).map((block) => block.tagName)).toEqual(["SECTION"]);
    const compactItems = readRevealItems(compact, () => ({
      top: 0,
      isShown: true,
    }));
    expect(compactItems.map(({ kind }) => kind)).toEqual(["block"]);
  });
});

describe("the blocks the pages mark", () => {
  it("REQ-MOT-05 /about: each offer, marked on its list item, each skill group and the list of links", () => {
    const offers = render(
      <OfferCards offers={services.offers} label="Headline offer" />,
    );
    expect(blocks(offers)).toEqual([...offers.querySelectorAll("li")]);

    const skills = render(<SkillGroups groups={about.skills} />);
    expect(blocks(skills)).toHaveLength(about.skills.length);

    const elsewhere = render(
      <ElsewhereList links={about.elsewhere} cv={about.cv} />,
    );
    expect(blocks(elsewhere).map((block) => block.tagName)).toEqual(["UL"]);

    const mark = render(<MarkPanel />);
    expect(blocks(mark)).toEqual([
      mark.querySelector('[data-testid="mark-panel"]'),
    ]);
  });

  it("REQ-MOT-05 /work's closing panel, /contact's dot floor and /privacy's list of parts", () => {
    const closing = render(
      <ClosingPanel
        text={pages.work.closing.text}
        action={pages.work.closing.action}
      />,
    );
    expect(blocks(closing)).toHaveLength(1);

    const floor = render(<DotFloor />);
    expect(blocks(floor)).toEqual([
      floor.querySelector('[data-testid="dot-floor"]'),
    ]);

    const contents = render(
      <PrivacyContents
        name={privacy.contents.name}
        parts={privacy.contents.parts}
      />,
    );
    expect(blocks(contents).map((block) => block.tagName)).toEqual(["NAV"]);
  });
});

describe("with scripts off", () => {
  it("REQ-MOT-05 REQ-CNT-01 the marks hide nothing: no waiting state and no inline style in the static HTML", () => {
    const study = coupOnline();
    const host = render(
      <>
        <StudyResults results={study.results} />
        <StudyFacts study={study} />
        <StudyNeighbours slug="coup-online" />
        <OfferCards offers={services.offers} label="Headline offer" />
        <DotFloor />
      </>,
    );
    expect(blocks(host).length).toBeGreaterThan(0);
    expect(host.querySelector(`[${REVEAL_WAITING}]`)).toBeNull();
    expect(host.querySelector("[style]")).toBeNull();
  });
});

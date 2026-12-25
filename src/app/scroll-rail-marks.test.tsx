import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { fullStudies, studies } from "@/content";
import { story } from "@/content/story";
import type { Study } from "@/content/types";
import {
  RAIL_HOLD_ATTRIBUTE,
  RAIL_LIGHT_ATTRIBUTE,
  RAIL_PART_ATTRIBUTE,
  RAIL_TONE_ATTRIBUTE,
} from "@/components/motion/scroll-rail-marks";

import AboutPage from "./about/page";
import ContactPage from "./contact/page";
import HomePage from "./page";
import PrivacyPage from "./privacy/page";
import V1Page from "./v1/page";
import StudyPage from "./work/[slug]/page";
import WorkPage from "./work/page";

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

async function studyPage(study: Study) {
  return render(
    await StudyPage({
      params: Promise.resolve({ slug: study.slug }),
    } as PageProps<"/work/[slug]">),
  );
}

function partsOf(page: Element) {
  return [...page.querySelectorAll(`[${RAIL_PART_ATTRIBUTE}]`)].map((part) => ({
    id: part.id,
    name: part.getAttribute(RAIL_PART_ATTRIBUTE),
    heading:
      page
        .querySelector(`[id="${part.getAttribute("aria-labelledby")}"]`)
        ?.textContent?.trim() ?? null,
  }));
}

describe("the scroll rail's marks on the pages", () => {
  it("REQ-MOT-08 the home page marks its five chapters by their labels, takes the glow over all but About, and holds over the field", () => {
    const page = render(<HomePage />);
    expect(partsOf(page).map(({ id, name }) => ({ id, name }))).toEqual([
      { id: "field", name: story.labels.bloom.name },
      { id: "work", name: story.labels.work.name },
      { id: "making-of", name: story.labels["making-of"].name },
      { id: "about", name: story.labels.about.name },
      { id: "contact", name: story.labels.contact.name },
    ]);
    const tones = [...page.querySelectorAll("section[data-chapter]")].map(
      (chapter) => [
        chapter.getAttribute("data-chapter"),
        chapter.getAttribute(RAIL_TONE_ATTRIBUTE),
      ],
    );
    expect(tones).toEqual([
      ["hero", "field"],
      ["bloom", "field"],
      ["work", "field"],
      ["making-of", "field"],
      ["about", null],
      ["contact", "field"],
    ]);
    expect(
      [...page.querySelectorAll(`[${RAIL_HOLD_ATTRIBUTE}]`)].map((e) => e.id),
    ).toEqual(["field"]);
  });

  it("REQ-MOT-08 every study page marks each part by its own heading, and a full study's picture is light", async () => {
    for (const study of studies) {
      const page = await studyPage(study);
      const parts = partsOf(page);
      const isFull = fullStudies.some((full) => full.slug === study.slug);
      const hasLinks = study.kind === "short" && study.links.length > 0;
      const hasCredits = study.kind === "full" && study.credits !== undefined;
      const ids = isFull
        ? [
            "summary",
            "problem",
            "approach",
            "hard-part",
            "results",
            "would-change",
            "links",
            ...(hasCredits ? ["credits"] : []),
          ]
        : // A short study without a live link or code has no Links part.
          ["what", "why", "stack", ...(hasLinks ? ["links"] : [])];
      expect(
        parts.map((part) => part.id),
        study.slug,
      ).toEqual(ids);
      for (const part of parts) {
        expect(part.id, study.slug).not.toBe("");
        expect(part.name, study.slug).toBe(part.heading);
      }
      const light = page.querySelectorAll(`[${RAIL_LIGHT_ATTRIBUTE}]`);
      const hasPicture =
        page.querySelector("[data-carry-picture] img") !== null;
      expect(light.length > 0, study.slug).toBe(isFull && hasPicture);
    }
  });

  it("REQ-MOT-08 /about, /privacy and /v1 mark their parts by their headings; pages with no parts mark none", () => {
    const about = partsOf(render(<AboutPage />));
    expect(about.map((part) => part.id)).toEqual([
      "offers",
      "skills",
      "elsewhere",
    ]);
    const privacy = partsOf(render(<PrivacyPage />));
    expect(privacy.map((part) => part.id)).toEqual([
      "analytics",
      "storage",
      "contact-form",
      "hosting",
      "common-questions",
      "questions",
    ]);
    const archive = partsOf(render(<V1Page />));
    expect(archive.map((part) => part.id)).toEqual([
      "before-and-after",
      "gallery",
    ]);
    for (const part of [...about, ...privacy, ...archive]) {
      expect(part.name).toBe(part.heading);
    }
    expect(partsOf(render(<WorkPage />))).toEqual([]);
    expect(partsOf(render(<ContactPage />))).toEqual([]);
  });
});

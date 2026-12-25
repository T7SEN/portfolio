import { describe, expect, it } from "vitest";

import { shortStudies, studies } from "./index";
import { seo, studySeo } from "./seo";
import type { Seo } from "./seo";
import { studyInProgress } from "./unfinished.fixture";

const entries: readonly Seo[] = [
  ...Object.values(seo),
  ...studies.map(studySeo),
];

describe("titles and descriptions", () => {
  it("REQ-SEO-01 the home title is whole and names the lead role; every other page gives its name", () => {
    expect(seo["/"].title).toEqual({ whole: "T7SEN, Software Architect" });
    expect(
      entries
        .map(({ title }) => title)
        .filter((title) => title !== seo["/"].title),
    ).toEqual([
      "Work",
      "About",
      "Contact",
      "Privacy",
      "v1 archive",
      "Making-of",
      ...studies
        .filter(({ slug }) => slug !== "making-of")
        .map(({ title }) => `${title} study`),
    ]);
  });

  it("REQ-SEO-01 every description is its own, one line of 45 to 160 characters, with no marker", () => {
    const descriptions = entries.map(({ description }) => description);

    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const description of descriptions) {
      expect(description.length, description).toBeGreaterThanOrEqual(45);
      expect(description.length, description).toBeLessThanOrEqual(160);
      expect(description).not.toMatch(/\[(?:FILL|CONFIRM)/);
      expect(description).toMatch(/\.$/);
    }
  });

  it("REQ-CNT-10 no description says the visitor's own GPU draws the field", () => {
    for (const { description } of entries) {
      expect(description).not.toMatch(/rendered by your GPU|\blive GPU\b/i);
    }
    expect(seo["/"].description).toContain("built for your GPU.");
  });

  it("REQ-CNT-04 a short study's description is its listing's own words, so T7UI's says beta", () => {
    for (const study of [...shortStudies, studyInProgress]) {
      expect(studySeo(study).description).toBe(study.listing.what);
    }
    const beta = shortStudies.find(({ slug }) => slug === "t7ui");
    expect(beta && studySeo(beta).description).toContain("in beta");
  });
});

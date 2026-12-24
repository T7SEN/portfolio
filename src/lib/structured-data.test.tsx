import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { studies } from "@/content";
import { studySeo } from "@/content/seo";

import { JsonLd, jsonLdText, personData, studyData } from "./structured-data";

const MARKER = /\[(?:FILL|CONFIRM)/;

describe("structured data", () => {
  it("REQ-SEO-04 REQ-SEO-05 the person is T7SEN, with a role, an address and links, no picture and no other name", () => {
    const { sameAs, ...person } = personData();

    expect(person).toEqual({
      "@context": "https://schema.org",
      "@type": "Person",
      "@id": "https://t7sen.com/#person",
      name: "T7SEN",
      url: "https://t7sen.com",
      jobTitle: "Software Architect",
    });
    expect(sameAs).toContain("https://github.com/T7SEN");
    for (const href of sameAs) expect(href).toMatch(/^https:\/\/\S+$/);
  });

  it("REQ-SEO-04 a study is a work by that person, at its own address, with no picture and no date", () => {
    for (const study of studies) {
      const data = studyData(study);
      expect(data).toEqual({
        "@context": "https://schema.org",
        "@type": "CreativeWork",
        name: study.title,
        description: studySeo(study).description,
        url: `https://t7sen.com/work/${study.slug}`,
        author: {
          "@type": "Person",
          "@id": personData()["@id"],
          name: "T7SEN",
        },
      });
      expect(data.description.length).toBeGreaterThan(0);
      expect(jsonLdText(data)).not.toMatch(MARKER);
    }
    expect(jsonLdText(personData())).not.toMatch(MARKER);
  });

  it("REQ-SEO-04 the script element holds data that parses back, and nothing in it can end the element", () => {
    const data = { name: "</script><b>&" };
    const markup = renderToStaticMarkup(<JsonLd data={data} />);

    expect(markup).toBe(
      '<script type="application/ld+json">{"name":"\\u003c/script>\\u003cb>&"}</script>',
    );
    expect(JSON.parse(jsonLdText(data))).toEqual(data);
  });
});

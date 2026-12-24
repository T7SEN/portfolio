import { studyHref } from "@/content";
import { about } from "@/content/about";
import { heroCopy, STATIC_TIER } from "@/content/hero";
import { isMarker } from "@/content/markers";
import { studySeo } from "@/content/seo";
import { site } from "@/content/site";
import type { Study } from "@/content/types";

import { pageAddress, SITE_URL } from "./page-metadata";

const CONTEXT = "https://schema.org";

/** The one id every page names T7SEN by. */
export const PERSON_ID = `${SITE_URL}/#person`;

/**
 * Who the site belongs to (REQ-SEO-04). Faceless: a name, an address, a role
 * and links, never a picture or another name (REQ-SEO-05). A link still
 * waiting for its address is left out.
 */
export function personData() {
  return {
    "@context": CONTEXT,
    "@type": "Person",
    "@id": PERSON_ID,
    name: site.name,
    url: SITE_URL,
    jobTitle: heroCopy(STATIC_TIER).eyebrow,
    sameAs: about.elsewhere
      .map((link): string => link.href)
      .filter((href) => !isMarker(href) && href.startsWith("https://")),
  };
}

/** A study as a work by T7SEN. No date: none is on record (REQ-SEO-04). */
export function studyData(study: Study) {
  return {
    "@context": CONTEXT,
    "@type": "CreativeWork",
    name: study.title,
    description: studySeo(study).description,
    url: pageAddress(studyHref(study.slug)),
    author: { "@type": "Person", "@id": PERSON_ID, name: site.name },
  };
}

/** Data as the text of a script element: no "<", so none of it can end the element. */
export function jsonLdText(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdText(data) }}
    />
  );
}

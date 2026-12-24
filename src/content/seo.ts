import { headlines, heroCopy, STATIC_TIER } from "./hero";
import { pages } from "./pages";
import { site } from "./site";
import type { Study, Text } from "./types";

/** A page's title and description, as search results and link previews show them. */
export type Seo = {
  /** A page's name, which gains the site's address, or the whole title. */
  title: Text | { whole: Text };
  description: Text;
};

const hero = heroCopy(STATIC_TIER);

// Each description says what its page holds in words the page itself uses,
// and is true on every device: none says the visitor's own device draws the
// field (A14).
export const seo = {
  "/": {
    title: { whole: `${site.name}, ${hero.eyebrow}` },
    description: `${headlines.still} ${hero.subLine}`,
  },
  "/work": { title: "Work", description: pages.work.intro },
  "/about": {
    title: "About",
    description:
      "T7SEN is a software architect who also streams competitive games, with a pull towards security, WebGPU and three.js.",
  },
  "/contact": {
    title: "Contact",
    description: `${pages.contact.intro} My CV is sent on request.`,
  },
  "/privacy": { title: "Privacy", description: pages.privacy.intro },
  "/v1": {
    title: "v1 archive",
    description:
      "The first version of t7sen.com, kept as an archive: a short before and after, then screenshots of five pages.",
  },
} as const satisfies Record<`/${string}`, Seo>;

/** A study's title and description. */
export function studySeo(study: Study): Seo {
  // The making-of is already about this site, so its name alone says it, and
  // its row's line names the fallback for devices that draw no live field.
  if (study.slug === "making-of") {
    return { title: "Making-of", description: study.listing.line };
  }
  return { title: `${study.title} study`, description: study.listing.what };
}

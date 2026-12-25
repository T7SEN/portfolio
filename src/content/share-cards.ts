import { SITE_HOST } from "@/lib/page-metadata";

import { about } from "./about";
import { heroCopy, STATIC_TIER } from "./hero";
import { getStudy, shortStudies, studyHref } from "./index";
import { pages, studyPage } from "./pages";
import type { seo } from "./seo";
import type { MonoLabel, ShortSlug, StudySlug, Text } from "./types";

/** Every page that can be shared, so a page with no card does not compile. */
export type CardPath = keyof typeof seo | ReturnType<typeof studyHref>;

/** The words and the picture of one page's share card (REQ-SEO-02). */
export type ShareCard = {
  /** The mono label over the title, its parts joined by a middle dot. */
  label: MonoLabel;
  title: Text;
  /** One short line under the title, two lines on the card at most. */
  line: Text;
  /** The page's address, without https. */
  address: Text;
  /** A file in assets/og, 690 by 630. */
  picture: `${string}.png`;
  /** What the card shows: its title and the shape in the field. */
  alt: Text;
};

/** The first sentence of a longer text. A dot inside an address ends nothing. */
export function firstSentence(text: Text): Text {
  return /^.*?\.(?=\s|$)/.exec(text)?.[0] ?? text;
}

function cardAlt(title: Text, shape: Text): Text {
  return `The title "${title}" beside ${shape}, drawn by the particle field.`;
}

type CardWords = Pick<ShareCard, "label" | "title" | "line" | "picture"> & {
  /** What the picture shows, as the alt text says it. */
  shape: Text;
};

function card(path: CardPath, { shape, ...words }: CardWords): ShareCard {
  return {
    ...words,
    address: path === "/" ? SITE_HOST : `${SITE_HOST}${path}`,
    alt: cardAlt(words.title, shape),
  };
}

function studyCard(
  slug: StudySlug,
  line: Text,
  shape: Text,
  picture: ShareCard["picture"] = `${slug}.png`,
): ShareCard {
  const study = getStudy(slug);
  if (!study) throw new Error(`No study: ${slug}`);
  // A study in progress says so here too, so its card never reads as a
  // shipped product (REQ-CNT-04).
  const kind =
    study.kind === "short" && study.inProgress
      ? studyPage.inProgress
      : studyPage.label[study.kind];
  return card(studyHref(slug), {
    label: [kind, study.tag],
    title: study.title,
    line,
    picture,
    shape,
  });
}

function listed(slug: StudySlug): { line: Text; what: Text } {
  const study = getStudy(slug);
  if (!study) throw new Error(`No study: ${slug}`);
  return study.listing;
}

// The short studies form no shape in the field, so their cards show its
// dotted flow lines.
const FLOW = "dotted flow lines";

/** The flow lines a short study with no picture of its own shows. */
const SHARED_PICTURE = "t7sen-url.png";

/** The short studies whose flow lines are a picture of their own. */
const OWN_PICTURES: Partial<Record<ShortSlug, ShareCard["picture"]>> = {
  "t7sen-url": SHARED_PICTURE,
  t7ui: "t7ui.png",
};

// Every short study in the list gets its card here, with its listing's line,
// so a new one needs no entry of its own. The list cannot tell the compiler
// that it holds every short slug, so share-cards.test.ts checks the paths.
const shortCards = Object.fromEntries(
  shortStudies.map(({ slug, listing }) => [
    studyHref(slug),
    studyCard(slug, listing.line, FLOW, OWN_PICTURES[slug] ?? SHARED_PICTURE),
  ]),
) as Record<`/work/${ShortSlug}`, ShareCard>;

const v1 = pages.work.table.v1;

/**
 * One card for each page. The words are the page's own, so a card says
 * nothing its page does not. The home title is the tier 3 headline, since a
 * card cannot know the viewer's device (A14).
 */
export const shareCards: Readonly<Record<CardPath, ShareCard>> = {
  "/": card("/", {
    label: [heroCopy(STATIC_TIER).eyebrow],
    title: heroCopy(STATIC_TIER).headline,
    line: heroCopy(STATIC_TIER).subLine,
    picture: "home.png",
    shape: "the T7 mark",
  }),
  "/work": card("/work", {
    label: [pages.work.label[0]],
    title: pages.work.heading,
    line: firstSentence(pages.work.intro),
    picture: "work.png",
    shape: "a dome of light",
  }),
  "/work/making-of": studyCard(
    "making-of",
    listed("making-of").what,
    "a stack of render passes",
  ),
  "/work/coup-online": studyCard(
    "coup-online",
    firstSentence(listed("coup-online").line),
    "a fan of cards",
  ),
  "/work/archelab": studyCard(
    "archelab",
    firstSentence(listed("archelab").line),
    "a chat message",
  ),
  ...shortCards,
  "/about": card("/about", {
    label: pages.about.label,
    title: pages.about.heading,
    line: firstSentence(about.paragraphs[0]),
    picture: "about.png",
    shape: "three dotted strands",
  }),
  "/contact": card("/contact", {
    label: pages.contact.label,
    title: pages.contact.heading,
    line: "Send a message, and I will reply by email.",
    picture: "contact.png",
    shape: "a constellation in the night sky over AlUla",
  }),
  "/privacy": card("/privacy", {
    label: pages.privacy.label,
    title: pages.privacy.heading,
    // The page's first line, cut to what fits on a card.
    line: "What this site counts, and what it keeps in your browser.",
    picture: "privacy.png",
    shape: "one glowing ball",
  }),
  "/v1": card("/v1", {
    label: [v1.builtWith],
    title: v1.title,
    line: v1.what,
    picture: "v1.png",
    shape: "the T7SEN wordmark",
  }),
};

/** The card of a study's page, or none for a slug that is no study. */
export function studyShareCard(slug: string): ShareCard | undefined {
  const study = getStudy(slug);
  return study && shareCards[studyHref(study.slug)];
}

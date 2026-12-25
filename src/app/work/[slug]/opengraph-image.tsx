import { notFound } from "next/navigation";

import { studySlugs } from "@/content";
import { studyShareCard } from "@/content/share-cards";
import { CARD_SIZE, CARD_TYPE, shareCardImage } from "@/lib/share-card";

// No alt here: this file could export only one for every study, so each
// study page names its card with its own text (pageMetadata's cardAlt).
// generateImageMetadata would give each its own too, but Next.js then swaps
// the generateStaticParams below for one that knows only the image's id, so
// no card would be built for any slug.
export const size = CARD_SIZE;
export const contentType = CARD_TYPE;

export const dynamicParams = false;

export function generateStaticParams() {
  return studySlugs.map((slug) => ({ slug }));
}

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const card = studyShareCard((await params).slug);
  if (!card) notFound();
  return shareCardImage(card);
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";

// By their own paths, not the study barrel: the full study holds a client
// island, the list of parts (REQ-PERF-04).
import { FullStudy } from "@/components/study/full-study";
import { ShortStudy } from "@/components/study/short-study";
import { getStudy, studyHref, studySlugs } from "@/content";
import { studySeo } from "@/content/seo";
import { shareCards } from "@/content/share-cards";
import { PAGE_MOVES } from "@/lib/nav-direction";
import { pageMetadata } from "@/lib/page-metadata";
import { JsonLd, studyData } from "@/lib/structured-data";

// Every study is built at build time; any other slug is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return studySlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/work/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const study = getStudy(slug);
  if (!study) notFound();

  const path = studyHref(study.slug);
  return pageMetadata({
    path,
    ...studySeo(study),
    cardAlt: shareCards[path].alt,
  });
}

export default async function StudyPage({ params }: PageProps<"/work/[slug]">) {
  const { slug } = await params;
  const study = getStudy(slug);
  if (!study) notFound();

  return (
    <ViewTransition enter={PAGE_MOVES} exit={PAGE_MOVES} default="none">
      {study.kind === "full" ? (
        <FullStudy study={study} />
      ) : (
        <ShortStudy study={study} />
      )}
      {/* Last, and inside: the page stays one ViewTransition. A data block
          is never drawn, so no move animates it. */}
      <JsonLd data={studyData(study)} />
    </ViewTransition>
  );
}

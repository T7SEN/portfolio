import type { Metadata } from "next";
import { ViewTransition } from "react";

import { PageTitle } from "@/components/pages";
import { Container } from "@/components/site";
import { V1Compare, V1Gallery } from "@/components/v1";
import { pages } from "@/content/pages";
import { seo } from "@/content/seo";
import { v1 } from "@/content/v1";
import { PAGE_MOVES } from "@/lib/nav-direction";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({ path: "/v1", ...seo["/v1"] });

// The archive of the first t7sen.com: pictures and a short before and after,
// never an export, since parts of v1 need services that are gone
// (REQ-CNT-09). Its words are in v1.ts. No link to its code: that repository
// is private.
export default function V1Page() {
  const { compare, gallery } = v1;

  return (
    <ViewTransition enter={PAGE_MOVES} exit={PAGE_MOVES} default="none">
      <Container className="flex flex-col gap-16 py-12 sm:gap-18 sm:py-16">
        <div className="flex flex-col gap-5">
          <PageTitle label={v1.label} page={seo["/v1"].title} id="page-heading">
            {pages.v1.title}
          </PageTitle>
          <p className="max-w-measure text-lead text-muted">{pages.v1.intro}</p>
        </div>

        <section
          id="before-and-after"
          aria-labelledby="before-and-after-heading"
          data-rail-part={compare.title}
          className="flex flex-col gap-6"
        >
          <h2 id="before-and-after-heading" className="text-heading">
            {compare.title}
          </h2>
          <V1Compare compare={compare} />
        </section>

        <section
          id="gallery"
          aria-labelledby="gallery-heading"
          data-rail-part={gallery.title}
          className="flex flex-col gap-6"
        >
          <h2 id="gallery-heading" className="text-heading">
            {gallery.title}
          </h2>
          <div className="mb-4 flex max-w-measure flex-col gap-2 text-base text-muted">
            {gallery.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
          <V1Gallery gallery={gallery} />
        </section>
      </Container>
    </ViewTransition>
  );
}

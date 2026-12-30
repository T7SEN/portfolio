import type { Metadata } from "next";
import { ViewTransition } from "react";

import {
  ElsewhereList,
  MarkPanel,
  OfferCards,
  PageTitle,
  SkillGroups,
} from "@/components/pages";
import { Container, PillLink, TextLink } from "@/components/site";
import { AboutWaveform } from "@/components/sound/about-waveform";
import { about } from "@/content/about";
import { pages } from "@/content/pages";
import { seo } from "@/content/seo";
import { services } from "@/content/services";
import { PAGE_MOVES } from "@/lib/nav-direction";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  path: "/about",
  ...seo["/about"],
});

// The CV is on request only: it carries the real name, so no file or download
// link ever ships (REQ-CNT-08).
export default function AboutPage() {
  const { sections } = pages.about;

  return (
    <ViewTransition enter={PAGE_MOVES} exit={PAGE_MOVES} default="none">
      <Container className="flex flex-col gap-16 py-12 sm:gap-18 sm:py-16">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-18">
          <div className="flex flex-col gap-5">
            <PageTitle
              label={pages.about.label}
              page={seo["/about"].title}
              id="page-heading"
            >
              {pages.about.heading}
            </PageTitle>
            {about.paragraphs.map((paragraph) => (
              <p key={paragraph} className="max-w-measure text-lead text-muted">
                {paragraph}
              </p>
            ))}
            {/* From 387 px the two fit one row in Geist by a hair, but not
                in the fallback font, so the row is set by width: a wrap taken
                back as the font arrives moved the page (REQ-PERF-03). */}
            <div className="mt-2 flex flex-col items-start gap-x-7 gap-y-3 min-[24.1875rem]:flex-row min-[24.1875rem]:items-center">
              <PillLink
                href={pages.about.action.href}
                variant="primary"
                size="lg"
              >
                {pages.about.action.label}
              </PillLink>
              <TextLink
                href={about.cv.ask.href}
                className="inline-flex min-h-11 items-center font-medium"
              >
                {about.cv.ask.label}
              </TextLink>
            </div>
          </div>
          {/* After the words in the source, so phones reach the heading first;
              from 1024 px it takes the start column, as the artboard has it. */}
          <MarkPanel className="h-56 sm:h-72 lg:order-first lg:h-[32.5rem]" />
        </div>

        <section
          id="offers"
          aria-labelledby="offers-heading"
          data-rail-part={sections.offers}
          className="flex flex-col gap-6"
        >
          <h2 id="offers-heading" className="text-heading">
            {sections.offers}
          </h2>
          <OfferCards offers={services.offers} label={pages.about.offerLabel} />
          <p className="text-base text-muted">{services.also}</p>
        </section>

        <div className="grid gap-16 lg:grid-cols-2 lg:gap-18">
          <section
            id="skills"
            aria-labelledby="skills-heading"
            data-rail-part={sections.skills}
            className="flex flex-col gap-5"
          >
            <h2 id="skills-heading" className="text-heading">
              {sections.skills}
            </h2>
            <SkillGroups groups={about.skills} />
          </section>
          <section
            id="elsewhere"
            aria-labelledby="elsewhere-heading"
            data-rail-part={sections.elsewhere}
            className="flex flex-col gap-3"
          >
            <h2 id="elsewhere-heading" className="text-heading">
              {sections.elsewhere}
            </h2>
            <ElsewhereList links={about.elsewhere} cv={about.cv} />
          </section>
        </div>
        {/* With sound on, its bars follow the sound (REQ-SND-03). */}
        <AboutWaveform />
      </Container>
    </ViewTransition>
  );
}

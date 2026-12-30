import type { Metadata } from "next";
import { type ReactNode, ViewTransition } from "react";

import { PageTitle } from "@/components/pages";
import { PrivacyContents } from "@/components/pages/privacy-contents";
import { Container, Label, Panel, RULE, TextLink, cx } from "@/components/site";
import { pages } from "@/content/pages";
import { privacy, type PrivacyPartId } from "@/content/privacy";
import { seo } from "@/content/seo";
import { PAGE_MOVES } from "@/lib/nav-direction";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  path: "/privacy",
  ...seo["/privacy"],
});

// Room over a part reached from the contents, on top of the room the page
// keeps for the bar, so its title lines up with the list held beside it.
const PART_ROOM = "scroll-mt-4";

type PartProps = { id: PrivacyPartId; title: string; children: ReactNode };

// Each part is a section under its own heading, so a screen reader can jump
// between them, and the contents list links to each by its id. The scroll
// rail marks each by its title (D-228).
function Part({ id, title, children }: PartProps) {
  const headingId = `${id}-heading`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-rail-part={title}
      className={cx("flex flex-col gap-4", PART_ROOM)}
    >
      <h2 id={headingId} className="text-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Paragraphs({ texts }: { texts: readonly string[] }) {
  return texts.map((text) => (
    <p key={text} className="text-muted">
      {text}
    </p>
  ));
}

// Static words only (REQ-PRIV-07): what the site counts, what it keeps in the
// browser and what happens to a message. The words are in privacy.ts. Three
// summary cards open the page, then the contents beside the parts: a list held
// in place from 1024 px, chips above the parts below it, marking the part being
// read (privacy-contents.tsx, D-201). Below the first screen the cards, the
// turning-off panel and each stored key and question rise into view once; the
// part titles rise word by word on their own (REQ-MOT-05).
export default function PrivacyPage() {
  const {
    updated,
    summary,
    contents,
    analytics,
    storage,
    contact,
    host,
    common,
    questions,
  } = privacy;

  return (
    <ViewTransition enter={PAGE_MOVES} exit={PAGE_MOVES} default="none">
      <Container className="flex flex-col gap-12 py-12 sm:gap-14 sm:py-16">
        <div className="flex flex-col gap-5">
          <PageTitle
            label={pages.privacy.label}
            page={seo["/privacy"].title}
            id="page-heading"
          >
            {pages.privacy.heading}
          </PageTitle>
          <p className="max-w-measure text-lead text-muted">
            {pages.privacy.intro}
          </p>
          <p className="max-w-measure text-muted">{privacy.note}</p>
          <p className="font-mono text-xs leading-[1.4] text-muted">
            {updated.label}: <time dateTime={updated.iso}>{updated.date}</time>
          </p>
        </div>

        <section aria-label={summary.name}>
          <ul className="grid gap-4 md:grid-cols-3">
            {summary.cards.map((card) => (
              <li key={card.label} data-reveal="">
                <Panel padding="md" className="flex h-full flex-col gap-2">
                  <Label as="p" size="xs" tone="glow" parts={[card.label]} />
                  <p className="text-[0.9375rem] leading-relaxed text-muted">
                    <strong className="font-semibold text-text">
                      {card.lead}
                    </strong>
                    {card.text}
                  </p>
                </Panel>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,44rem)] lg:gap-16">
          <PrivacyContents name={contents.name} parts={contents.parts} />

          <div className="flex flex-col gap-12 sm:gap-14">
            <Part id="analytics" title={analytics.title}>
              <Paragraphs texts={analytics.paragraphs} />
            </Part>

            <section
              id="turning-off"
              aria-labelledby="turning-off-heading"
              className={PART_ROOM}
            >
              <Panel
                padding="md"
                data-reveal=""
                className="flex flex-col gap-3"
              >
                <h2
                  id="turning-off-heading"
                  className="text-base font-semibold"
                >
                  {analytics.off.title}
                </h2>
                <p className="text-muted">{analytics.off.lead}</p>
                <ul className="flex list-disc flex-col gap-2 ps-5 text-muted marker:text-violet">
                  {analytics.off.ways.map((way) => (
                    <li key={way}>{way}</li>
                  ))}
                </ul>
              </Panel>
            </section>

            <Part id="storage" title={storage.title}>
              <Paragraphs texts={storage.paragraphs} />
              <dl className="mt-2 flex flex-col">
                {storage.keys.map((entry) => (
                  <div
                    key={entry.key}
                    data-reveal=""
                    className={cx(
                      "grid gap-x-6 gap-y-1.5 border-t py-4 last:border-b sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]",
                      RULE,
                    )}
                  >
                    <dt className="flex flex-col gap-1.5">
                      <span className="font-mono text-sm wrap-anywhere text-text">
                        {entry.key}
                      </span>
                      <Label
                        as="span"
                        size="xs"
                        parts={[storage.kinds[entry.kind]]}
                      />
                    </dt>
                    <dd className="text-muted">{entry.remembers}</dd>
                  </div>
                ))}
              </dl>
            </Part>

            <Part id="contact-form" title={contact.title}>
              <Paragraphs texts={contact.paragraphs} />
            </Part>

            <Part id="hosting" title={host.title}>
              <Paragraphs texts={host.paragraphs} />
            </Part>

            <Part id="common-questions" title={common.title}>
              <dl className="flex flex-col">
                {common.items.map((item) => (
                  <div
                    key={item.question}
                    data-reveal=""
                    className={cx(
                      "flex flex-col gap-1.5 border-t py-4 last:border-b",
                      RULE,
                    )}
                  >
                    <dt className="font-semibold text-text">{item.question}</dt>
                    <dd className="text-muted">{item.answer}</dd>
                  </div>
                ))}
              </dl>
            </Part>

            <Part id="questions" title={questions.title}>
              <p className="text-muted">{questions.text}</p>
              <TextLink
                href={questions.link.href}
                className="inline-flex min-h-11 items-center self-start font-medium"
              >
                {questions.link.label}
              </TextLink>
            </Part>
          </div>
        </div>
      </Container>
    </ViewTransition>
  );
}

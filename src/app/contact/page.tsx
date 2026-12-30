import type { Metadata } from "next";
import { ViewTransition } from "react";

import { ContactForm } from "@/components/contact/contact-form";
import { FORM_PANEL_PADDING } from "@/components/contact/form-panel";
import { CopyAddress } from "@/components/pages/copy-address";
import { DotFloor, PageTitle } from "@/components/pages";
import { Container, Panel } from "@/components/site";
import { pages } from "@/content/pages";
import { seo } from "@/content/seo";
import { PAGE_MOVES } from "@/lib/nav-direction";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  path: "/contact",
  ...seo["/contact"],
});

// The address is shown with a Copy button. The message form takes the end
// column, in a panel with its own fill, so the dots behind never sit under its
// words. The hiring panel and the form's panel rise into view once where they
// start below the first screen, each with its small heading (REQ-MOT-05).
export default function ContactPage() {
  const { address, hiring } = pages.contact;

  return (
    <ViewTransition enter={PAGE_MOVES} exit={PAGE_MOVES} default="none">
      <div className="relative isolate">
        <DotFloor />
        <Container className="grid gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-20">
          <div className="flex flex-col gap-5">
            <PageTitle
              label={pages.contact.label}
              page={seo["/contact"].title}
              id="page-heading"
            >
              {pages.contact.heading}
            </PageTitle>
            <p className="max-w-measure text-lead text-muted">
              {pages.contact.intro}
            </p>
            <CopyAddress
              email={address.email}
              href={address.href}
              copy={address.copy}
              className="mt-2"
            />
            <Panel
              padding="md"
              data-reveal=""
              className="mt-2 flex flex-col gap-1.5"
            >
              <h2 className="text-base font-semibold">{hiring.title}</h2>
              <p className="text-[0.9375rem] leading-relaxed text-muted">
                {hiring.text}
              </p>
            </Panel>
          </div>
          <Panel
            padding="none"
            data-reveal=""
            className={`self-start ${FORM_PANEL_PADDING}`}
          >
            <ContactForm withHeading />
          </Panel>
        </Container>
      </div>
    </ViewTransition>
  );
}

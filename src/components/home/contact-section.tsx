import { ContactForm } from "@/components/contact/contact-form";
import { FORM_PANEL_PADDING } from "@/components/contact/form-panel";
import { Container } from "@/components/site/container";
import { Panel } from "@/components/site/panel";
import { pages } from "@/content/pages";
import { story } from "@/content/story";

import { ChapterHeading } from "./chapter-heading";
import { ContactSky } from "./contact-sky";
import { HomeSection } from "./home-section";
import { ServicesSection } from "./services-section";
import { StoryScene } from "./story-scene";

// The last chapter is as tall as its words, with no room above them. The
// services sit at the start; at the end, the framed panel, which stands in
// front of the field's sky (data-stage="contact": the sky names nothing
// behind it, D-146). The message form fills that panel: its fields are in
// the static HTML, and with scripts off the address takes their place.
export function ContactSection() {
  const { contact } = pages.home;

  return (
    <HomeSection id="contact" chapter="contact">
      <Container className="py-20 lg:py-32">
        <ChapterHeading
          id="contact-heading"
          label={story.labels.contact}
          title={contact.title}
        />
        <StoryScene chapter="contact" />
        <ContactSky />
        <div className="mt-10 grid items-start gap-12 lg:mt-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <ServicesSection />
          <div data-stage="contact">
            <Panel padding="none" className={FORM_PANEL_PADDING}>
              <ContactForm />
            </Panel>
          </div>
        </div>
      </Container>
    </HomeSection>
  );
}

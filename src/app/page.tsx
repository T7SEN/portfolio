import type { Metadata } from "next";
import { ViewTransition } from "react";

import {
  AboutSection,
  BloomSection,
  ContactSection,
  Hero,
  MakingOfSection,
  SectionAddress,
  WorkSection,
} from "@/components/home";
import { StoryDriver } from "@/components/story";
import { pages } from "@/content/pages";
import { PAGE_MOVES } from "@/lib/nav-direction";

// The layout's title template does not apply to a page in its own segment,
// so the home title is set in full here.
export const metadata: Metadata = {
  title: { absolute: pages.home.title },
};

// Static HTML: the six chapters of the scroll story in order (REQ-SCR-01),
// the services inside the contact chapter (REQ-CNT-11). The story driver and
// the field arrive later and never hold back this text (REQ-CNT-01).
//
// Each chapter is as tall as its content and its own padding, so no screen
// of the page goes by without words: the hero is the first screen below the
// bar; work, making-of, about and contact are their words, rows and panels,
// with the room above the about heading where the field draws its strands
// as part of that content. Two stretches are held. In the field chapter one
// screen stays put (position sticky) with its label, tier readout and note
// while the T7 mark and then the T7SEN wordmark form behind it. Its room,
// 260svh on phones and 220svh from lg (BLOOM_ROOMS in
// src/engine/runtime/story.ts), gives the field's timeline the pace it had
// before P4, so the mark forms well after the chapter arrives (D-118). In
// the making-of the pass cards slide sideways through a held screen of
// their own once the page's script runs, on a screen with room for a card
// and with calm off (home/pass-viewer.tsx, D-119); otherwise they lie still
// in a grid, as tall as its content.
//
// Once the page scrolls, the address follows the chapter being read:
// "/#field", "/#work", "/#making-of", "/#about", "/#contact", and the plain
// "/" on the hero (section-address.tsx, D-170).
//
// A move to or from another page slides the chapters by its direction
// (REQ-MOT-01). No wrapper element: the chapters stay main's own children,
// where the story and its tests find them, and the ViewTransition names
// each one.
export default function HomePage() {
  return (
    <ViewTransition enter={PAGE_MOVES} exit={PAGE_MOVES} default="none">
      <Hero />
      <BloomSection />
      <WorkSection />
      <MakingOfSection />
      <AboutSection />
      <ContactSection />
      <SectionAddress />
      <StoryDriver />
    </ViewTransition>
  );
}

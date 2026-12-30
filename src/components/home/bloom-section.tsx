import { Container } from "@/components/site/container";
import { site } from "@/content/site";
import { story } from "@/content/story";

import { ChapterHeading } from "./chapter-heading";
import { FieldNote } from "./field-note";
import { FieldStill } from "./field-still";
import { HeldPlate } from "./held-plate";
import { HomeSection } from "./home-section";
import { PointerRing } from "./pointer-ring";
import { StoryScene } from "./story-scene";
import { TierReadout } from "./tier-readout";

// The field chapter (its chapter name stays "bloom"; its id, the page's
// address "/#field", is "field" since D-170): the field is the content, from
// the dot's bloom through the T7SEN mark and the wordmark to the flow lines.
// One screen holds on screen through the whole chapter (position sticky), as
// the preview shows the label, the tier and the note with the wordmark: the
// label at the top start, the tier at the top end and the note at the bottom
// start, clear of the formation in the middle and of the bar, which can
// come back over the held screen. Each brings its own plate,
// since the veil's plates scroll with the page (held-plate.tsx). The
// chapter is the one with a held stretch: its room is BLOOM_ROOMS screens
// in src/engine/runtime/story.ts (260svh on phones, 220svh from lg), long
// enough for the dot, the mark and the wordmark at the pace the field's
// timeline (BLOOM_AT) sets through it. The two change together; a test
// holds them equal. On tier 3 the screen shows the wordmark's still.
export function BloomSection() {
  return (
    <HomeSection
      id="field"
      chapter="bloom"
      name={site.names.field}
      hold
      className="relative min-h-[260svh] lg:min-h-[220svh]"
    >
      <div data-part="field-screen" className="sticky top-0 isolate h-svh">
        <FieldStill />
        <Container
          width="full"
          className="flex h-full flex-col justify-between gap-8 pt-[calc(var(--bar-h)+1.25rem)] pb-8 lg:pb-10"
        >
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <HeldPlate>
              <ChapterHeading id="bloom-heading" label={story.labels.bloom} />
            </HeldPlate>
            <HeldPlate>
              <TierReadout variant="field" />
            </HeldPlate>
          </div>
          <StoryScene chapter="bloom" />
          {/* As wide as its words, so the plate behind it stays at the start
              and the field's lines run on beside it. */}
          <HeldPlate className="self-start">
            <FieldNote />
          </HeldPlate>
        </Container>
      </div>
      <PointerRing />
    </HomeSection>
  );
}

import { SectionLink } from "@/components/motion/section-link";
import { ArrowIcon } from "@/components/site/arrow-icon";
import { CalmToggle } from "@/components/site/calm-toggle";
import { cx } from "@/components/site/class-names";
import { Container } from "@/components/site/container";
import { PILL_ARROW } from "@/components/site/hover";
import { Label } from "@/components/site/label";
import { PillLink, pillClassName } from "@/components/site/pill";
import { SiteAnchor } from "@/components/site/site-anchor";
import { heroCopy, STATIC_TIER } from "@/content/hero";
import { site } from "@/content/site";

import { HeroHeadline } from "./hero-headline";
import { ScrollCue } from "./scroll-cue";
import { StoryScene } from "./story-scene";
import { TierReadout } from "./tier-readout";

// The hero fills the first screen below the bar, which keeps Skip intro in view
// from the first frame (REQ-NAV-01). The bar is one row on every width: 68 px
// (4.25rem) below 1024 px and 100 px (6.25rem) from 1024 px (site-header.tsx).
// svh is the height with the phone browser's bars showing. Phones under 40rem
// tall (a 375 by 667 phone with its bars showing is about 548 px) get tighter
// spacing and a smaller dot room: at 375 by 548 the hero then needs about 415
// px of the 480 px below the bar, by the font metrics. At 320 px wide and short
// heights the content can still be taller than this minimum, so Skip intro can
// end below the fold there (D-063).
//
// The hero is that first screen and no more: the field chapter starts at its
// foot, and the bloom begins as its top reaches the middle of the screen
// (D-081).
//
// The layout is one grid per breakpoint, so the links keep one order for
// the keyboard everywhere: See the work, Send a message, Skip intro, Calm.
// Below 640 px the blocks dissolve into one two-column grid (display:
// contents): the dot's place, the words, See the work across the width, the
// tier readout, then Send a message and Skip intro on one row. From 640 px
// the dot's place sits above the words and the foot carries Skip intro, the
// scroll cue and the Calm switch; from 1024 px the dot sits beside the
// sub-line and the actions at the inline end.
//
// A phone held sideways (40rem to 64rem wide, at most 30rem tall) dissolves
// the blocks again, so See the work and Skip intro are on its first screen
// (REQ-NAV-01): the words at the start, the dot beside them, and the actions,
// Skip intro and Calm on one row, 44 px tall. Below 44rem wide Calm takes a
// row of its own. The headline follows the width at a smaller size, as from
// 1024 px, so it leaves the dot its room. Two gaps are set by the plates
// behind text, which merge where boxes are 32 px apart or nearer and would
// then cover the dot: the one under the bar and the one over the actions.
export function Hero() {
  const copy = heroCopy(STATIC_TIER);

  return (
    <section
      aria-label={site.names.intro}
      data-chapter="hero"
      data-bar-page={site.names.intro}
      data-rail-tone="field"
    >
      <Container
        width="full"
        className={cx(
          "grid min-h-[calc(100svh_-_4.25rem)] grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(4rem,1fr)] gap-x-4 pt-2 pb-4 sm:grid-cols-1 sm:grid-rows-[1fr_auto] sm:gap-y-8 sm:pb-8 lg:min-h-[calc(100svh_-_6.25rem)]",
          "max-sm:[@media(max-height:40rem)]:grid-rows-[minmax(2.5rem,1fr)] max-sm:[@media(max-height:40rem)]:pt-1 max-sm:[@media(max-height:40rem)]:pb-2",
          // On phones the hero paints over the soft plates of the field chapter
          // just under it (held-plate.tsx), which would grey its last row.
          "max-sm:relative max-sm:z-1 sm:max-lg:[@media(max-height:30rem)]:relative sm:max-lg:[@media(max-height:30rem)]:z-1",
          "sm:max-lg:[@media(max-height:30rem)]:[--text-display:clamp(2rem,0.2rem_+_4.5vw,3rem)]",
          "sm:max-lg:[@media(max-height:30rem)]:grid-cols-[repeat(3,max-content)_minmax(0,1fr)] sm:max-lg:[@media(max-height:30rem)]:grid-rows-none sm:max-lg:[@media(max-height:30rem)]:content-center sm:max-lg:[@media(max-height:30rem)]:gap-x-3 sm:max-lg:[@media(max-height:30rem)]:gap-y-1 sm:max-lg:[@media(max-height:30rem)]:pt-[1.3rem] sm:max-lg:[@media(max-height:30rem)]:pb-0",
        )}
      >
        <div className="max-sm:contents sm:mx-auto sm:grid sm:w-full sm:max-w-[73rem] sm:grid-rows-[minmax(4rem,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:grid-rows-none lg:content-center lg:py-10 sm:max-lg:[@media(max-height:30rem)]:contents">
          {/* The dot's place: the story measures this empty box, and the
              field draws the dot at its centre. Below 1024 px the halo
              reaches the box's edges, and the box is the room between the
              bar and the eyebrow, never over a word; from 1024 px the box
              keeps its size and the halo goes by the window's width
              (haloReach in the engine). */}
          <div
            aria-hidden="true"
            className="relative max-sm:col-span-2 lg:col-start-2 lg:row-span-2 lg:row-start-3 sm:max-lg:[@media(max-height:30rem)]:col-start-4 sm:max-lg:[@media(max-height:30rem)]:row-span-3 sm:max-lg:[@media(max-height:30rem)]:row-start-1"
          >
            <div
              data-stage="dot"
              className="absolute inset-0 lg:m-auto lg:size-64"
            />
          </div>
          <div className="max-sm:contents lg:contents sm:max-lg:[@media(max-height:30rem)]:contents">
            {/* The eyebrow's box is as wide as its words at every width,
                and so, from 1024 px, is the headline's, not both columns:
                the plates behind text follow these boxes and merge, so a
                full width box would dim the dot beside them. The eyebrow
                brings a denser plate of its own: on a narrow screen the dot
                glides past it (D-128). */}
            <Label
              parts={[copy.eyebrow]}
              tone="violet"
              size="md"
              dense
              className={cx(
                "mt-2 justify-self-start max-sm:col-span-2 sm:mt-0 lg:col-span-2",
                "max-sm:[@media(max-height:40rem)]:mt-1",
                "sm:max-lg:[@media(max-height:30rem)]:col-span-full sm:max-lg:[@media(max-height:30rem)]:col-start-1 sm:max-lg:[@media(max-height:30rem)]:row-start-1",
              )}
            />
            <HeroHeadline
              id="hero-headline"
              className={cx(
                "mt-3 max-sm:col-span-2 sm:mt-6 lg:col-span-2 lg:justify-self-start",
                "max-sm:[@media(max-height:40rem)]:mt-2",
                "sm:max-lg:[@media(max-height:30rem)]:relative sm:max-lg:[@media(max-height:30rem)]:col-span-full sm:max-lg:[@media(max-height:30rem)]:col-start-1 sm:max-lg:[@media(max-height:30rem)]:row-start-2 sm:max-lg:[@media(max-height:30rem)]:mt-0 sm:max-lg:[@media(max-height:30rem)]:justify-self-start",
              )}
            />
            <p
              className={cx(
                "mt-4 max-w-[32.5rem] text-lead text-muted max-sm:col-span-2 sm:mt-7 lg:col-start-1",
                "max-sm:[@media(max-height:40rem)]:mt-2",
                "sm:max-lg:[@media(max-height:30rem)]:col-span-full sm:max-lg:[@media(max-height:30rem)]:col-start-1 sm:max-lg:[@media(max-height:30rem)]:row-start-3 sm:max-lg:[@media(max-height:30rem)]:mt-0 sm:max-lg:[@media(max-height:30rem)]:mb-7.5 sm:max-lg:[@media(max-height:30rem)]:max-w-[22rem] sm:max-lg:[@media(max-height:30rem)]:text-base sm:max-lg:[@media(max-height:30rem)]:leading-normal",
              )}
            >
              {copy.subLine}
            </p>
            <StoryScene chapter="hero" />
          </div>
          <div className="max-sm:contents sm:mt-10 sm:flex sm:flex-wrap sm:items-center sm:gap-3 lg:col-start-1 sm:max-lg:[@media(max-height:30rem)]:contents">
            <PillLink
              href="/work"
              variant="primary"
              size="lg"
              className={cx(
                "mt-6 max-sm:col-span-2 sm:mt-0",
                "max-sm:[@media(max-height:40rem)]:mt-3 max-sm:[@media(max-height:40rem)]:min-h-11",
                "sm:max-lg:[@media(max-height:30rem)]:col-start-1 sm:max-lg:[@media(max-height:30rem)]:min-h-11",
              )}
            >
              {copy.primaryAction}
            </PillLink>
            <TierReadout
              variant="hero"
              className={cx(
                "mt-2 max-sm:col-span-2 sm:hidden",
                "max-sm:[@media(max-height:40rem)]:mt-1",
              )}
            />
            {/* A text link with its arrow on phones, as the phone preview
                draws it; an outline pill from 640 px. As a text link it
                lifts with no glow round it (REQ-MOT-04). */}
            <SiteAnchor
              href="/contact"
              className={cx(
                pillClassName({ variant: "outline", size: "lg" }),
                "mt-1 justify-self-start max-sm:min-h-11 max-sm:min-w-0 max-sm:border-0 max-sm:px-0 max-sm:py-0 max-sm:shadow-none! max-sm:ring-0! sm:mt-0",
                "max-sm:[@media(max-height:40rem)]:mt-0",
                "sm:max-lg:[@media(max-height:30rem)]:min-h-11",
              )}
            >
              {copy.secondaryAction}
              <ArrowIcon
                direction="forward"
                className={cx("size-4 text-glow sm:hidden", PILL_ARROW)}
              />
            </SiteAnchor>
          </div>
        </div>
        <div className="max-sm:contents sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-end sm:gap-4 sm:max-lg:[@media(max-height:30rem)]:contents">
          {/* id "work" is Skip intro's target (REQ-NAV-01), which the page
              scrolls to rather than jumping (section-link.tsx, D-176). Its
              arrow comes before the words in the pill, after them on a
              phone's row. */}
          <SectionLink
            href="#work"
            className={cx(
              pillClassName({ variant: "quiet", size: "sm" }),
              "mt-1 justify-self-end max-sm:min-w-0 max-sm:border-0 max-sm:px-0 max-sm:py-0 max-sm:font-sans max-sm:text-[0.9375rem] max-sm:font-medium max-sm:tracking-normal max-sm:shadow-none! max-sm:ring-0! sm:mt-0 sm:justify-self-start",
              "max-sm:[@media(max-height:40rem)]:mt-0",
            )}
          >
            <ArrowIcon direction="down" className="size-3.5 max-sm:hidden" />
            {copy.cornerControl}
            <ArrowIcon
              direction="down"
              className="size-4 text-glow sm:hidden"
            />
          </SectionLink>
          <ScrollCue
            label={copy.scrollCue}
            className="max-sm:hidden sm:max-lg:[@media(max-height:30rem)]:hidden"
          />
          <CalmToggle
            variant="pill"
            className="justify-self-end max-sm:hidden sm:max-[44rem]:[@media(max-height:30rem)]:col-span-full"
          />
        </div>
      </Container>
    </section>
  );
}

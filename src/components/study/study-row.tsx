import { ViewTransition } from "react";

import { Chip } from "@/components/site/chip";
import { cx } from "@/components/site/class-names";
import { Label } from "@/components/site/label";
import { TextLink } from "@/components/site/text-link";
import { studyHref, studyNumber } from "@/content";
import type { FullStudy } from "@/content/types";
import { MORPH_WORDS, studyMorph } from "@/lib/nav-direction";

import { CountUp } from "./count-up";
import { RowQuote } from "./row-quote";
import { SecondaryLink } from "./secondary-link";
import { StudyFrame } from "./study-frame";

type StudyRowProps = {
  study: FullStudy;
  /** The study link's words ("Read the case study"). */
  readLabel: string;
};

// Hover and keyboard focus anywhere in a row (REQ-MOT-04). The frame's border
// turns glow with a soft glow under it, its lattice comes up, and it lifts
// 4 px with the details. On tier 3 the still inside brightens. On tiers 1
// and 2 the frame is a window onto the field: the story's runner raises the
// shape's stage with the frame on every frame of the lift (story-runner.ts,
// frameLift in story-stage.ts) [T7SEN, 21 Nov 2026], and a backdrop filter
// over the frame brightens the live shape behind it. A press settles the row
// with a brighter border. Calm and reduced motion keep the light and drop
// the lift.
const ROW_FRAME = cx(
  "group/row",
  "[&>[data-stage=frame]]:[transition:border-color_350ms_cubic-bezier(0.4,0,0.2,1),box-shadow_500ms_cubic-bezier(0.16,1,0.3,1),translate_500ms_cubic-bezier(0.16,1,0.3,1)]",
  "hover:[&>[data-stage=frame]]:border-glow/55 has-focus-visible:[&>[data-stage=frame]]:border-glow/55 has-[a:active]:[&>[data-stage=frame]]:border-glow/75",
  "hover:[&>[data-stage=frame]]:shadow-[0_28px_60px_-34px_color-mix(in_oklab,var(--color-glow)_70%,transparent),0_0_0_1px_color-mix(in_oklab,var(--color-glow)_12%,transparent)]",
  "has-focus-visible:[&>[data-stage=frame]]:shadow-[0_28px_60px_-34px_color-mix(in_oklab,var(--color-glow)_70%,transparent),0_0_0_1px_color-mix(in_oklab,var(--color-glow)_12%,transparent)]",
  "hover:[&>[data-stage=frame]]:-translate-y-1 has-focus-visible:[&>[data-stage=frame]]:-translate-y-1 has-[a:active]:[&>[data-stage=frame]]:translate-y-0",
  "calm:[&>[data-stage=frame]]:translate-none! motion-reduce:[&>[data-stage=frame]]:translate-none!",
);

const ROW_STILL = cx(
  "[&_[data-part=frame-still]]:[transition:filter_600ms_cubic-bezier(0.16,1,0.3,1),opacity_700ms_ease-out]",
  "hover:[&_[data-part=frame-still]]:brightness-145 hover:[&_[data-part=frame-still]]:saturate-120",
  "has-focus-visible:[&_[data-part=frame-still]]:brightness-145 has-focus-visible:[&_[data-part=frame-still]]:saturate-120",
  "has-[a:active]:[&_[data-part=frame-still]]:brightness-145 has-[a:active]:[&_[data-part=frame-still]]:saturate-120",
  "[&>[data-stage=frame]>div]:[transition:opacity_500ms_cubic-bezier(0.16,1,0.3,1)]",
  "hover:[&>[data-stage=frame]>div]:opacity-40 has-focus-visible:[&>[data-stage=frame]>div]:opacity-40",
);

// The live shape brightens as the tier 3 still does: a backdrop filter on a
// layer over the frame reaches the field's canvas behind the page (a
// transform is no backdrop root, so the lifted frame does not cut it off).
const ROW_FIELD_GLOW = cx(
  "[&>[data-stage=frame]]:after:pointer-events-none [&>[data-stage=frame]]:after:absolute [&>[data-stage=frame]]:after:inset-0 [&>[data-stage=frame]]:after:rounded-[inherit]",
  "[&>[data-stage=frame]]:after:[transition:backdrop-filter_500ms_cubic-bezier(0.16,1,0.3,1)]",
  "hover:[&>[data-stage=frame]]:after:backdrop-brightness-145 hover:[&>[data-stage=frame]]:after:backdrop-saturate-120",
  "has-focus-visible:[&>[data-stage=frame]]:after:backdrop-brightness-145 has-focus-visible:[&>[data-stage=frame]]:after:backdrop-saturate-120",
  "[&>[data-stage=frame]:has([data-part=frame-still])]:after:hidden",
);

const ROW_DETAILS = cx(
  "[transition:translate_500ms_cubic-bezier(0.16,1,0.3,1)]",
  "group-hover/row:-translate-y-1 group-has-focus-visible/row:-translate-y-1",
  "group-has-[a:active]/row:translate-y-0 group-has-[a:active]/row:[transition-duration:100ms]",
  "calm:translate-none! motion-reduce:translate-none!",
);

// A full study on the home page: its frame on the inline start side, where
// the field forms the study's shape, and its details on the end side. Below
// 1024 px the frame sits above the details. Its title and its frame morph
// into the study page's title and picture when the study opens from here
// without the field (REQ-MOT-02). The study link's words are the same in
// every row, so its name goes on with the title, visually hidden. A whole number among its figures counts up
// once as it comes on screen (REQ-MOT-06).
export function StudyRow({ study, readLabel }: StudyRowProps) {
  const { listing, slug } = study;
  const headingId = `study-${slug}`;

  return (
    <article
      aria-labelledby={headingId}
      className={cx(
        "grid items-center gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14",
        ROW_FRAME,
        ROW_STILL,
        ROW_FIELD_GLOW,
      )}
    >
      <StudyFrame slug={slug} />
      <div className={ROW_DETAILS}>
        <Label parts={[studyNumber(slug), listing.kind]} />
        <h3
          id={headingId}
          className="mt-3.5 font-display text-2xl leading-tight font-semibold tracking-[-0.01em] lg:text-[2rem]"
        >
          <ViewTransition {...studyMorph(slug, "title")}>
            <span className={MORPH_WORDS}>{study.title}</span>
          </ViewTransition>
        </h3>
        <p className="mt-4 leading-[1.6] text-muted">{listing.line}</p>
        <ul className="mt-5 flex flex-wrap gap-2">
          {listing.stack.map((item) => (
            <Chip as="li" key={item}>
              {item}
            </Chip>
          ))}
        </ul>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4">
          {listing.metrics.map((metric) => (
            <div key={metric.label}>
              <Label as="dt" size="xs" parts={[metric.label]} />
              <dd className="mt-1.5 text-[0.9375rem] text-text">
                {metric.whole === undefined ? (
                  metric.value
                ) : (
                  <CountUp value={metric.whole} />
                )}
              </dd>
            </div>
          ))}
        </dl>
        {listing.quote !== undefined && <RowQuote quote={listing.quote} />}
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-1">
          {/* A label, not hidden text, as in the study table: Chromium sets a
              visually hidden span apart with a space before the comma. */}
          <TextLink
            href={studyHref(slug)}
            aria-label={`${readLabel}, ${study.title}`}
            className="inline-flex min-h-11 items-center text-[0.9375rem] font-medium"
          >
            {readLabel}
          </TextLink>
          {listing.secondary !== undefined && (
            <SecondaryLink link={listing.secondary} />
          )}
        </div>
      </div>
    </article>
  );
}

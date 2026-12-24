import { cx, HAIRLINE_STRONG, RULE } from "@/components/site/class-names";
import {
  CARD_FOCUS,
  CARD_LIFT,
  CARD_MOTION,
  CARD_PRESS,
} from "@/components/site/hover";
import { Label } from "@/components/site/label";
import { SiteAnchor } from "@/components/site/site-anchor";
import { studies, studyHref, studySlugs } from "@/content";
import { studyPage } from "@/content/pages";
import type { Study, StudySlug } from "@/content/types";

type StudyNeighboursProps = {
  slug: StudySlug;
  className?: string;
};

type Direction = "previous" | "next";

function NeighbourCard({
  study,
  direction,
  className,
}: {
  study: Study;
  direction: Direction;
  className?: string;
}) {
  const isNext = direction === "next";
  // The arrows point out of the page, toward the study they lead to, and
  // mirror on right-to-left pages. On hover and focus each nudges 4 px its
  // own way, back for the previous card; a transform, so the mirror turns
  // the nudge with the arrow (REQ-MOT-04).
  const arrow = (
    <span
      aria-hidden="true"
      className={cx(
        "inline-block text-glow rtl:-scale-x-100",
        "[transition:transform_300ms_cubic-bezier(0.16,1,0.3,1)] motion-reduce:transform-none! calm:transform-none!",
        isNext
          ? "group-hover/card:transform-[translateX(4px)] group-focus-visible/card:transform-[translateX(4px)]"
          : "group-hover/card:transform-[translateX(-4px)] group-focus-visible/card:transform-[translateX(-4px)]",
      )}
    >
      {isNext ? "→" : "←"}
    </span>
  );

  return (
    <SiteAnchor
      href={studyHref(study.slug)}
      rel={isNext ? "next" : "prev"}
      className={cx(
        "group group/card flex min-h-11 flex-col gap-2 rounded-2xl border bg-surface p-6",
        RULE,
        CARD_MOTION,
        CARD_LIFT,
        CARD_FOCUS,
        CARD_PRESS,
        isNext && "items-end text-end",
        className,
      )}
    >
      <Label
        as="span"
        parts={[isNext ? studyPage.more.next : studyPage.more.previous]}
      />{" "}
      <span className="max-w-full text-xl font-semibold wrap-anywhere text-text transition-colors group-hover:text-paper group-focus-visible:text-paper">
        {isNext ? (
          <>
            {study.title} {arrow}
          </>
        ) : (
          <>
            {arrow} {study.title}
          </>
        )}
      </span>
    </SiteAnchor>
  );
}

// The studies before and after this one in the study order (REQ-CNT-07), as
// two raised cards. The first study has no previous card and the last no
// next card; a lone next card keeps to the end column. The pair rises into
// view as one block (REQ-MOT-05), marked on the nav rather than the cards, so
// the reveal's transform never meets a card's own hover lift.
export function StudyNeighbours({ slug, className }: StudyNeighboursProps) {
  const index = studySlugs.indexOf(slug);
  const previous = studies[index - 1];
  const next = studies[index + 1];
  if (previous === undefined && next === undefined) return null;

  return (
    <nav
      aria-label={studyPage.more.name}
      data-reveal=""
      className={cx(
        "grid grid-cols-1 gap-4 border-t pt-10 sm:grid-cols-2 sm:gap-5",
        HAIRLINE_STRONG,
        className,
      )}
    >
      {previous !== undefined && (
        <NeighbourCard study={previous} direction="previous" />
      )}
      {next !== undefined && (
        <NeighbourCard
          study={next}
          direction="next"
          className={previous === undefined ? "sm:col-start-2" : undefined}
        />
      )}
    </nav>
  );
}

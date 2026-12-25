import { TextLink } from "@/components/site/text-link";
import { studyPage } from "@/content/pages";
import type { Credits } from "@/content/types";

import { StudyPart } from "./study-part";

export const CREDITS_ID = "credits";

const LINE = "max-w-measure leading-[1.7] text-muted";

/**
 * The open sources a study's work draws on, each with its author and its
 * licence. It stands after the seven parts and is not one of them, so the
 * list of parts leaves it out (REQ-CNT-03). A licence's name keeps to one
 * line; a source's may break, so large text still fits a phone.
 */
export function StudyCredits({ credits }: { credits: Credits }) {
  return (
    <StudyPart id={CREDITS_ID} title={studyPage.credits}>
      <p data-reveal="" className={LINE}>
        {credits.lead}
      </p>
      {credits.sources.map(({ before, source, by, licence, after }) => (
        <p key={source.href} data-reveal="" className={LINE}>
          {before}{" "}
          <TextLink href={source.href} className="wrap-anywhere">
            {source.label}
          </TextLink>{" "}
          {by}{" "}
          <TextLink href={licence.href} className="whitespace-nowrap">
            {licence.label}
          </TextLink>
          {after}
        </p>
      ))}
    </StudyPart>
  );
}

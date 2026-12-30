"use client";

import { useLayoutEffect } from "react";

import { cx, LINK_HOVER } from "@/components/site/class-names";
import { LINK_PRESS } from "@/components/site/hover";
import { Label } from "@/components/site/label";
import { LinkWords } from "@/components/site/text-link";
import { startBackPlace } from "@/lib/back-place";
import { usePartInView } from "@/lib/part-in-view";

export type ContentsPart = { id: string; title: string };

type StudyContentsProps = {
  /** The mono label over the list, which also names it. */
  label: string;
  /** The parts in page order, each with the id of its section. */
  parts: readonly ContentsPart[];
  className?: string;
};

const LABEL_ID = "study-contents-label";

/**
 * The list of a study's parts, at the inline start and held in view from
 * 1024 px, with the part being read in glow. The static HTML is the plain
 * list of links, so it works with JavaScript off. A Windows contrast theme
 * paints every link one colour, so there an underline marks the part being
 * read. The list rises into view as one block when it starts below the first
 * screen (REQ-MOT-05).
 */
export function StudyContents({ label, parts, className }: StudyContentsProps) {
  // Above every part, the first is the one to read next.
  const current = usePartInView(parts, parts[0]?.id);

  // The links below put a part in the address, so Back needs its place kept.
  useLayoutEffect(() => startBackPlace(window), []);

  return (
    <nav
      aria-labelledby={LABEL_ID}
      data-reveal=""
      className={cx(
        "lg:sticky lg:top-[calc(var(--bar-room)+1rem)] lg:self-start",
        className,
      )}
    >
      <Label id={LABEL_ID} parts={[label]} />
      <ol className="mt-2.5 grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:grid-cols-1">
        {parts.map((part, index) => {
          const isCurrent = part.id === current;
          return (
            <li key={part.id}>
              <a
                href={`#${part.id}`}
                aria-current={isCurrent ? "location" : undefined}
                className={cx(
                  "inline-flex min-h-11 items-center text-[0.9375rem]",
                  isCurrent
                    ? "text-glow forced-colors:underline forced-colors:decoration-2 forced-colors:underline-offset-4"
                    : "text-text",
                  LINK_HOVER,
                  LINK_PRESS,
                )}
              >
                <LinkWords>{`${index + 1}. ${part.title}`}</LinkWords>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

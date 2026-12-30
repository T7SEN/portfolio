"use client";

import { useLayoutEffect } from "react";

import { cx } from "@/components/site/class-names";
import { startBackPlace } from "@/lib/back-place";
import { usePartInView } from "@/lib/part-in-view";

type Part = { id: string; label: string };

type PrivacyContentsProps = {
  /** The list's accessible name. */
  name: string;
  parts: readonly Part[];
};

/**
 * The privacy page's contents (D-201): a link to each part, chips below 1024 px
 * and a plain list beside the parts from it. The part being read is marked,
 * aria-current="location" and in glow, and the mark follows the scroll; none is
 * marked in the static HTML or above the first part. The list rises into view
 * as one block when it starts below the first screen (REQ-MOT-05).
 */
export function PrivacyContents({ name, parts }: PrivacyContentsProps) {
  const current = usePartInView(parts);

  // The links below put a part in the address, so Back needs its place kept.
  useLayoutEffect(() => startBackPlace(window), []);

  return (
    <nav
      aria-label={name}
      data-reveal=""
      className="lg:sticky lg:top-[calc(var(--bar-room)+1rem)] lg:self-start"
    >
      <ul className="flex flex-wrap gap-2 lg:flex-col lg:flex-nowrap lg:gap-1 lg:border-s lg:border-raised lg:ps-4">
        {parts.map((part) => (
          <li key={part.id}>
            <a
              href={`#${part.id}`}
              aria-current={current === part.id ? "location" : undefined}
              className={cx(
                // A chip on a phone and a tablet, a plain line beside the
                // parts from 1024 px; the part being read in glow.
                "inline-flex min-h-11 items-center rounded-full border border-edge/40 px-4 text-sm text-muted transition-colors hover:text-paper focus-visible:text-paper lg:rounded-none lg:border-0 lg:px-0",
                "aria-[current=location]:border-glow/60 aria-[current=location]:text-text lg:aria-[current=location]:text-glow",
                // A contrast theme takes the colours away.
                "forced-colors:aria-[current=location]:underline forced-colors:aria-[current=location]:decoration-2 forced-colors:aria-[current=location]:underline-offset-4",
              )}
            >
              {part.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

"use client";

import { usePathname } from "next/navigation";
import { type RefObject, useEffect, useRef, useState } from "react";

import { type BarPlaceShown, type BarSession, startBar } from "./bar-session";
import { cx } from "./class-names";

type BarGroundProps = { bar: RefObject<HTMLElement | null> };

/**
 * What the bar gains once the page moves under it: its ground, and the place
 * being read, in the middle from 1024 px and in the wordmark's room beside
 * the mark below it. The place is for the eye alone: the page's own headings
 * and lists say it to a screen reader, which this would only interrupt.
 */
export function BarGround({ bar }: BarGroundProps) {
  const pathname = usePathname();
  const session = useRef<BarSession | null>(null);
  const [{ words, from }, setPlace] = useState<BarPlaceShown>({
    words: null,
    from: "below",
  });

  useEffect(() => {
    if (bar.current === null) return;
    const started = startBar(bar.current, setPlace);
    session.current = started;
    return () => {
      session.current = null;
      started.stop();
    };
  }, [bar]);

  useEffect(() => {
    session.current?.arrive();
  }, [pathname]);

  return (
    <>
      <div aria-hidden="true" data-part="bar-ground" />
      <div
        aria-hidden="true"
        data-part="bar-place"
        // The veil's plates lie on the page; the bar's ground is its own.
        data-plate="none"
        className="font-mono text-xs leading-none font-medium text-muted uppercase"
      >
        {words !== null && (
          <span
            key={`${words.lead?.text} ${words.name}`}
            data-from={from}
            className="block truncate"
          >
            {words.lead !== null && (
              <span
                data-lead={words.lead.kind}
                className={cx(words.lead.kind === "number" && "text-glow")}
              >
                {`${words.lead.text} / `}
              </span>
            )}
            {words.name}
          </span>
        )}
      </div>
    </>
  );
}

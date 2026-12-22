"use client";

import { useEffect, useRef } from "react";

import { afterFirstContent } from "@/components/engine/after-first-content";
import { cx } from "@/components/site/class-names";

import { formatWhole, startCountUp } from "./count-up-session";

type CountUpProps = {
  /** A real whole number from the content model (ResultRow's whole). */
  value: number;
  className?: string;
};

/**
 * A whole number that counts up once from 0 as it comes on screen
 * (REQ-MOT-06). The static HTML holds the exact value. Screen readers hear
 * only that, from a visually hidden copy, never the moving digits. The digits
 * sit over a hidden copy of the exact value in tabular figures, so the
 * number's width never changes while it counts (REQ-PERF-03), and they are
 * left out of a copy, so copying the figure gives it once. In calm mode and
 * under reduced motion it stays as it is. Nothing starts before first
 * content, so a number already in view by then is left alone.
 */
export function CountUp({ value, className }: CountUpProps) {
  const digits = useRef<HTMLSpanElement>(null);
  const exact = formatWhole(value);

  useEffect(() => {
    const element = digits.current;
    if (element === null) return;
    let stop: (() => void) | null = null;
    const cancelWait = afterFirstContent(() => {
      stop = startCountUp(element, value);
    });
    return () => {
      cancelWait();
      stop?.();
      stop = null;
    };
  }, [value]);

  return (
    <span data-count-up="" className={cx("tabular-nums", className)}>
      <span className="sr-only">{exact}</span>
      <span aria-hidden="true" className="inline-grid select-none">
        <span data-part="exact" className="invisible col-start-1 row-start-1">
          {exact}
        </span>
        <span
          ref={digits}
          data-part="digits"
          className="col-start-1 row-start-1"
        >
          {exact}
        </span>
      </span>
    </span>
  );
}

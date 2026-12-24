"use client";

import { useId, useSyncExternalStore } from "react";

import { calmStore } from "@/lib/calm-store";

import { cx } from "./class-names";
import { pillClassName } from "./pill";

/**
 * pill: the hero's corner switch. words: the footer's pill, which says its
 * state in words. The bar's switch left the bar at P5, for Sound, Ctrl K and
 * Menu; calm stays in the hero's corner, the footer and the palette.
 */
export type CalmToggleVariant = "pill" | "words";

/**
 * A switch in a contrast theme (forced colours), which drops author fills
 * and shadows but keeps the system's own colours: the track outlined, the
 * knob filled, both in the theme's highlight when on.
 */
export const SWITCH_TRACK =
  "forced-colors:outline-1 forced-colors:outline-[ButtonText] forced-colors:group-aria-checked:outline-[Highlight]";
export const SWITCH_KNOB =
  "forced-colors:bg-[ButtonText] forced-colors:group-aria-checked:bg-[Highlight]";

type CalmToggleProps = {
  variant?: CalmToggleVariant;
  className?: string;
};

/**
 * Calm mode for anyone (REQ-A11Y-04): the field stops and smooth scroll goes.
 * Every form reads and writes the one calm store, so they always agree, and
 * each shows a press in the next frame, before the page's own work for calm
 * starts (REQ-PERF-02). The
 * OS reduced motion setting always wins, so while it asks for calm the switch
 * stays on and says why (REQ-A11Y-03).
 */
export function CalmToggle({ variant = "pill", className }: CalmToggleProps) {
  const { calm, system } = useSyncExternalStore(
    calmStore.subscribeShown,
    calmStore.getShown,
    calmStore.getServerSnapshot,
  );
  const noteId = useId();

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={calm}
        aria-describedby={system ? noteId : undefined}
        // Asks for the opposite of what the switch shows. Under the OS
        // setting that clears only the visitor's own choice.
        onClick={() => calmStore.press(!calm)}
        className={cx(
          "group",
          pillClassName({ variant: "quiet", size: "sm", gap: false }),
          "gap-2.5",
          // With scripts off nothing moves (no field, no smooth scroll, and
          // CSS honours the OS setting by itself), so the switch would do
          // nothing; it is hidden then.
          "noscript:hidden",
          className,
        )}
      >
        <span>
          Calm mode
          {variant === "words" && (
            // The state as a word for sighted visitors; assistive technology
            // hears it from aria-checked, so the name stays "Calm mode".
            <span aria-hidden="true" className="group-aria-checked:text-glow">
              {calm ? " on" : " off"}
            </span>
          )}
        </span>
        {variant !== "words" && (
          // The state in place as well as in colour: the knob sits at the
          // start, muted, when off and at the end, glow, when on. Turning
          // calm on moves it at once: a slide would stand still while the
          // page does its work for calm. In a contrast theme, which takes
          // the fills away, SWITCH_TRACK and SWITCH_KNOB draw both.
          <span
            aria-hidden="true"
            className={cx(
              "relative h-[18px] w-8 shrink-0 rounded-full bg-raised transition-shadow group-aria-checked:shadow-[inset_0_0_0_1px_var(--color-glow)] group-aria-checked:transition-none",
              SWITCH_TRACK,
            )}
          >
            <span
              className={cx(
                "absolute start-[3px] top-[3px] size-3 rounded-full bg-muted transition-[inset-inline-start,background-color] group-aria-checked:start-[17px] group-aria-checked:bg-glow group-aria-checked:transition-none",
                SWITCH_KNOB,
              )}
            />
          </span>
        )}
      </button>
      <span id={noteId} hidden>
        Your device asks for reduced motion, so calm stays on.
      </span>
    </>
  );
}

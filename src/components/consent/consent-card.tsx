"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { isCoverUp, watchCover } from "@/components/loader/cover-watch";
import { cx } from "@/components/site/class-names";
import { TextLink } from "@/components/site/text-link";
import { consentCopy, consentStateOf } from "@/content/consent";
import { consentStore } from "@/lib/analytics/consent-store";

import { placeCard } from "./card-place";

// The static HTML holds no card, whatever the browser's state turns out to be.
const serverCoverUp = () => true;

// The small buttons inside the pill: 36 px tall, above the 24 px minimum
// (WCAG 2.5.8), so the pill stays one slim line.
const SMALL_BUTTON =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:text-paper";

/**
 * The analytics notice (REQ-PRIV-01): analytics are on from the first load,
 * and this card says so and offers the way out. A small pill [T7SEN, 19 Nov
 * 2026, "C · Small pill"]: a dot and "Analytics on", Privacy, Turn off and a
 * close; what is counted is said on the privacy page. Larger text or wider
 * spacing wraps it onto a second line instead of off the screen (WCAG
 * 1.4.4, 1.4.12), its corners as round as the one line's. A labelled region
 * fixed at the bottom end of the screen, so it shifts nothing; never a dialog: it
 * takes no focus and holds none, and the page under it stays in use. It
 * shows once the browser's state is read (never in the static HTML), while
 * analytics are on and the card has not been answered, so not under a do
 * not track signal and not where storage is blocked; never while the
 * loader's cover is up; and never over the hero's controls, the making-of
 * slide's, the form's Send or the control that holds focus (card-place.ts).
 * The close leaves analytics on; Turn off opts out and closes it, and a polite status says
 * so. After that the footer's control and the palette's action keep the
 * choice in reach (REQ-PRIV-06). It fades in and moves nowhere, in calm
 * mode as well.
 */
export function ConsentCard() {
  const consent = useSyncExternalStore(
    consentStore.subscribe,
    consentStore.getSnapshot,
    consentStore.getServerSnapshot,
  );
  const coverUp = useSyncExternalStore(watchCover, isCoverUp, serverCoverUp);
  const pathname = usePathname();
  const card = useRef<HTMLElement>(null);
  // Turn off was pressed here, so its result is this card's to say.
  const [isTurnedOff, setIsTurnedOff] = useState(false);

  const state = consentStateOf(consent);
  const isDue = state === "on" && !consent.cardSeen && !coverUp;

  // Before the card's first paint, so it never flashes over the hero's
  // controls; again on each page, since only the home page has a hero.
  useLayoutEffect(() => {
    const element = card.current;
    if (!isDue || element === null) return;
    return placeCard(element);
  }, [isDue, pathname]);

  const { card: copy } = consentCopy;

  return (
    <>
      {isDue && (
        <section
          ref={card}
          aria-label={copy.name}
          data-part="consent-card"
          className={cx(
            "fixed start-4 end-4 bottom-4 z-50 flex flex-wrap items-center justify-end gap-1 rounded-[1.4375rem] border border-edge/55 bg-surface py-1 ps-4 pe-1 shadow-[0_0.5rem_1.5rem_rgb(0_0_0/0.5)] max-[22.5rem]:ps-3 sm:start-auto sm:end-6 sm:bottom-6 lg:end-10 lg:bottom-10",
            // Opacity alone fades. Were visibility part of the transition,
            // the card would stay visible to the browser for the 0.2 s after
            // it gives way, and its unseen buttons would take a Tab, or a
            // press meant for the control under them. So it comes in with a
            // fade and goes at once.
            "transition-opacity duration-200 ease-out data-give-way:invisible data-give-way:opacity-0 starting:opacity-0",
            // Held still while the page under it moves (REQ-MOT-01,
            // globals.css).
            "[view-transition-name:consent-pill]",
          )}
        >
          <span
            aria-hidden="true"
            className="me-2 size-2 shrink-0 rounded-full bg-glow max-[22.5rem]:hidden"
          />
          <p className="me-auto font-mono text-xs tracking-[0.06em] whitespace-nowrap text-text uppercase max-[22.5rem]:tracking-normal">
            {copy.label}
          </p>
          <TextLink
            href={copy.privacy.href}
            variant="muted"
            // Below 360 px the pill drops its dot and some padding, so it stays
            // one line on a 320 px screen. From there to 364 px its words
            // need 4 px of the padding here.
            className="inline-flex min-h-9 items-center px-2 text-[0.8125rem] max-[22.5rem]:px-1 max-[22.75rem]:px-1.5"
          >
            {copy.privacy.label}
          </TextLink>
          <button
            type="button"
            data-part="consent-turn-off"
            onClick={() => {
              setIsTurnedOff(true);
              consentStore.optOut();
            }}
            className={cx(
              SMALL_BUTTON,
              "border border-edge/55 px-3 text-[0.8125rem] font-medium whitespace-nowrap text-text hover:border-edge hover:text-paper max-[22.5rem]:px-2.5",
            )}
          >
            {copy.turnOff}
          </button>
          <button
            type="button"
            data-part="consent-keep"
            aria-label={copy.keep}
            onClick={() => consentStore.dismissCard()}
            className={cx(
              SMALL_BUTTON,
              "min-w-9 border border-edge/55 text-muted hover:text-paper",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </section>
      )}
      {/* In the page from the start, so the words are said as they arrive
          (4.1.3). The card has gone by then, and the footer's control shows
          the same state to the eye. */}
      <div role="status" data-part="consent-status" className="sr-only">
        {isTurnedOff && state !== "on"
          ? consentCopy.footer[state].status
          : null}
      </div>
    </>
  );
}

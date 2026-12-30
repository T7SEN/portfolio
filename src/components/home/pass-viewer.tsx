"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { cx, HAIRLINE } from "@/components/site/class-names";
import { Container } from "@/components/site/container";
import { LINK_PRESS } from "@/components/site/hover";
import { Panel } from "@/components/site/panel";
import { LinkWords } from "@/components/site/text-link";
import { passPosition, passViewer } from "@/content/passes";
import { LIVE_PASSES, PASSES, type PassId } from "@/engine/story";
import { calmStore } from "@/lib/calm-store";
import { tierStore, type TierSnapshot } from "@/lib/tier-store";

import { PassStrip } from "./pass-strip";
import { stripPlaces } from "./pass-strips";

/**
 * Whether the field draws a pass live in its strip: only with calm off, and
 * only once a tier 1 or 2 field has drawn the halftone, whose own steps the
 * passes are, for a pass its tier draws (LIVE_PASSES). The soft look has no
 * passes. Every other strip shows its picture, tagged as one, so no strip
 * claims a live pass the device is not drawing.
 */
export function isPassLive(
  pass: PassId,
  { tier, ready, look }: Pick<TierSnapshot, "tier" | "ready" | "look">,
  calm: boolean,
): boolean {
  if (calm || !ready || look !== "halftone") return false;
  if (tier !== 1 && tier !== 2) return false;
  return LIVE_PASSES[tier].includes(pass);
}

/**
 * How far from the screen the frame's pictures are fetched, in screens:
 * far enough that they are decoded before a quick scroll brings it in, near
 * enough that a visitor who never comes this way loads none.
 */
const FETCH_REACH = "250% 0px";

// Whether the page's script has taken the static HTML over: false in it and
// while React does, so both draw every pass's words.
function subscribeToNothing() {
  return () => {};
}

const taken = () => true;
const notYetTaken = () => false;

/** Which control closed or opened a strip, and so where focus goes on to. */
type FocusMove = "words" | "names" | null;

const LABEL_CLASS =
  "font-mono text-xs leading-[1.4] tracking-[0.14em] text-violet uppercase";
const TITLE_CLASS =
  "mt-2 font-display text-[1.25rem] leading-tight font-semibold sm:text-[1.375rem]";

/** The panel's pages share one cell, so it is as tall as the tallest. */
function pageClass(isShown: boolean): string {
  return cx(
    "min-w-0 [grid-area:1/1] motion-reduce:transition-none calm:transition-none",
    isShown
      ? "opacity-100 [transition:opacity_300ms_ease-out_80ms]"
      : "invisible opacity-0 [transition:opacity_200ms_ease-out,visibility_0s_200ms]",
  );
}

/**
 * The making-of chapter's pass viewer (REQ-ENG-09): one frame, in which the
 * field forms the T7 mark, cut into five strips, each showing the mark as
 * one render pass of the frame draws it, all five at the same moment. A tap,
 * a click or Enter opens a strip wide and shows its pass's words in the
 * panel; the same again, or the panel's own button, closes it. The page
 * scrolls past the frame like any other part: nothing here listens to a
 * wheel, a finger or a scroll key (REQ-SCR-02).
 *
 * The static HTML has the frame with its pictures and the words of every
 * pass one under the other, so all of it reads before any script runs and
 * with none (REQ-CNT-01). In calm mode, on tier 3 and wherever a pass is not
 * drawn live its strip keeps its picture, tagged as one.
 *
 * The frame is sized to fit the screen under the chapter's heading, all but
 * its foot on a laptop, since the field forms the mark only while most of
 * the frame is on the screen (story-passes.ts, FRAME_SHARE). A strip drawn
 * live shows no picture on the way: the particles are seen going in. The
 * story marks the viewer once the mark has formed (mark-hold.ts), for the one
 * strip that keeps a picture beside live ones.
 */
export function PassViewer() {
  const id = useId();
  const frameRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusMove = useRef<FocusMove>(null);
  // The pass whose name was pressed, or whose words were closed.
  const lastOpen = useRef<PassId>(PASSES[0]);
  const [open, setOpen] = useState<PassId | null>(null);
  const [isNear, setIsNear] = useState(false);
  const tier = useSyncExternalStore(
    tierStore.subscribe,
    tierStore.getSnapshot,
    tierStore.getServerSnapshot,
  );
  const { calm } = useSyncExternalStore(
    calmStore.subscribe,
    calmStore.getSnapshot,
    calmStore.getServerSnapshot,
  );
  const isTaken = useSyncExternalStore(subscribeToNothing, taken, notYetTaken);
  const live = PASSES.filter((pass) => isPassLive(pass, tier, calm));
  const places = stripPlaces(open === null ? null : PASSES.indexOf(open));

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    if (typeof IntersectionObserver === "undefined") {
      // Without it the browser's own lazy loading fetches them.
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setIsNear(true);
      },
      { rootMargin: FETCH_REACH },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const show = useCallback((pass: PassId | null, move: FocusMove) => {
    focusMove.current = move;
    if (pass !== null) lastOpen.current = pass;
    setOpen(pass);
  }, []);

  // A press on a control of the panel hides the page it is on, so focus goes
  // on to the page that comes: the pass's name over its words, or the name
  // in the list the visitor came from. A strip keeps its own focus.
  useLayoutEffect(() => {
    const move = focusMove.current;
    focusMove.current = null;
    if (move === null) return;
    panelRef.current
      ?.querySelector<HTMLElement>(
        move === "words"
          ? `[data-pass-words="${open}"] h3`
          : `[data-pass-name="${lastOpen.current}"]`,
      )
      ?.focus({ preventScroll: true });
  }, [open]);

  return (
    <div
      data-pass-viewer=""
      className="group/viewer [--open-ease:cubic-bezier(0.16,1,0.3,1)] [--open-ms:520ms] [--pass-frame:clamp(20rem,calc(100svh-19rem),35rem)]"
    >
      <Container className="mt-10 grid gap-5 md:grid-cols-2 md:items-center md:gap-8 lg:mt-14 lg:grid-cols-[var(--pass-frame)_minmax(0,1fr)] lg:gap-14">
        {/* No plate under any word in the frame, those kept for assistive
            technology too: a plate would lie dark over the field's passes
            (story-stage.ts), and the words here stand on their own grounds. */}
        <div
          ref={frameRef}
          data-pass-stage=""
          data-plate="none"
          className="[container-type:size] relative mx-auto aspect-square w-full max-w-(--pass-frame) overflow-hidden rounded-2xl"
        >
          <ol aria-label={passViewer.group}>
            {PASSES.map((pass, index) => (
              <PassStrip
                key={pass}
                pass={pass}
                place={places[index] ?? { at: "0px", width: "0px" }}
                isOpen={open === pass}
                isLive={live.includes(pass)}
                isAmongLive={live.length > 0 && !live.includes(pass)}
                isNear={isNear}
                wordsId={`${id}-${pass}`}
                showsId={`${id}-${pass}-shows`}
                onPress={
                  isTaken
                    ? () => show(open === pass ? null : pass, null)
                    : undefined
                }
              />
            ))}
          </ol>
          {/* The frame's border, and round it the page's own ground: the
              field draws its passes in square corners. */}
          <span
            aria-hidden="true"
            data-part="pass-border"
            className={cx(
              "pointer-events-none absolute inset-0 rounded-2xl border shadow-[0_0_0_1rem_var(--color-void)]",
              HAIRLINE,
            )}
          />
          {live.length === 0 && (
            <span
              data-part="pass-stills-tag"
              className="pointer-events-none absolute end-2.5 bottom-2.5 rounded-md bg-void/86 px-1.75 py-1.25 font-mono text-xs leading-none tracking-[0.08em] text-muted uppercase"
            >
              {passViewer.still.frame}
            </span>
          )}
        </div>
        <Panel padding="md" className="min-w-0">
          <div
            ref={panelRef}
            data-plate="own"
            className={isTaken ? "grid" : "flex flex-col gap-8"}
          >
            {isTaken && (
              <div
                data-part="pass-names"
                className={cx(pageClass(open === null), "print:hidden")}
              >
                <p className={LABEL_CLASS}>{passViewer.all.label}</p>
                <h3 className={TITLE_CLASS}>{passViewer.all.title}</h3>
                <ul className="mt-3 grid gap-x-6 sm:max-md:grid-cols-2">
                  {PASSES.map((pass, index) => (
                    <li key={pass}>
                      <button
                        type="button"
                        data-pass-name={pass}
                        aria-expanded={open === pass}
                        aria-controls={`${id}-${pass}`}
                        onClick={() => show(pass, "words")}
                        className="flex min-h-11 w-full cursor-pointer touch-manipulation items-center gap-4 text-start font-medium transition-colors hover:text-paper focus-visible:text-paper motion-reduce:transition-none"
                      >
                        <span
                          aria-hidden="true"
                          className="font-mono text-xs tracking-[0.12em] text-violet"
                        >
                          0{index + 1}
                        </span>
                        {passViewer.passes[pass].title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {PASSES.map((pass) => {
              const copy = passViewer.passes[pass];
              return (
                <div
                  key={pass}
                  id={`${id}-${pass}`}
                  data-pass-words={pass}
                  className={
                    isTaken
                      ? cx(
                          pageClass(open === pass),
                          "print:visible print:mb-6 print:opacity-100 print:[grid-area:auto]",
                        )
                      : undefined
                  }
                >
                  <p className={LABEL_CLASS}>{passPosition(pass)}</p>
                  <h3 tabIndex={-1} className={TITLE_CLASS}>
                    {copy.title}
                  </h3>
                  {copy.body.map((text) => (
                    <p
                      key={text}
                      className="mt-3 text-[0.9375rem] leading-[1.55] text-muted lg:text-base"
                    >
                      {text}
                    </p>
                  ))}
                  {isTaken && (
                    <button
                      type="button"
                      onClick={() => show(null, "names")}
                      className={cx(
                        LINK_PRESS,
                        "mt-2 inline-flex min-h-11 cursor-pointer touch-manipulation items-center text-[0.9375rem] font-medium print:hidden",
                      )}
                    >
                      <LinkWords underlined>{passViewer.back}</LinkWords>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      </Container>
    </div>
  );
}

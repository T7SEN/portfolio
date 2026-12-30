import { EGG_SECONDS, PASSES } from "@/engine/story";
import type { ChapterId, PassCard, Stage, Stages } from "@/engine/types";
import { calmStore, type CalmStore } from "@/lib/calm-store";
import { tierStore, type TierStore } from "@/lib/tier-store";
import type { Motion } from "@/lib/load-motion";
import {
  storyBridge,
  type StoryBridge,
  type StoryState,
} from "@/lib/story-bridge";

import { createMarkHold, DRAWN_ATTRIBUTE } from "./mark-hold";
import {
  INTRO_REVEAL,
  REVEAL_START,
  TITLE_FADE,
  TITLE_REVEAL,
} from "./motion-timing";
import { readStoryElements } from "./story-dom";
import {
  isViewerNear,
  measureFrameStage,
  measurePassCards,
  measurePassLayout,
  samePasses,
  type PassLayout,
} from "./story-passes";
import {
  isReached,
  resolveStory,
  rowInView,
  sameStory,
  type Span,
} from "./story-progress";
import {
  frameLift,
  measureLayout,
  sameStages,
  stagesAt,
  type PageLayout,
} from "./story-stage";
import {
  PLATE_SOFT,
  VEIL_FADE_MS,
  clearAreas,
  isVeilOpen,
  plateClip,
  plateColour,
  plates,
  veilFor,
  type ClearRect,
  type PageRect,
} from "./story-veil";

/**
 * The layer that holds the veil's plates (story-veil.ts): positioned at the
 * top of the page, so the plates scroll with the text, and stacked between
 * the field (-z-10) and the page. It is a child of body, outside header,
 * main and footer.
 */
function createPlateLayer(doc: Document): HTMLElement {
  const layer = doc.createElement("div");
  layer.dataset.part = "veil-plates";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: "100%",
    height: "0",
    zIndex: "-5",
    pointerEvents: "none",
    // Its own compositing layer: the plates' soft shadows are drawn once,
    // not again with every repaint of the page around them.
    willChange: "transform",
  });
  doc.body.append(layer);
  return layer;
}

// Each plate is cut where a study frame is (story-veil.ts, plateClip), so
// its soft edge never dims the field inside the frame.
function drawPlates(
  layer: HTMLElement,
  blocks: readonly PageRect[],
  clear: readonly ClearRect[],
) {
  const colour = plateColour();
  layer.replaceChildren(
    ...blocks.map((block) => {
      const plate = layer.ownerDocument.createElement("div");
      Object.assign(plate.style, {
        position: "absolute",
        top: `${block.top}px`,
        left: `${block.left}px`,
        width: `${block.right - block.left}px`,
        height: `${block.bottom - block.top}px`,
        background: colour,
        borderRadius: `${PLATE_SOFT / 2}px`,
        boxShadow: `0 0 ${PLATE_SOFT}px ${PLATE_SOFT / 2}px ${colour}`,
      });
      const clip = plateClip(block, clear);
      if (clip !== null) plate.style.clipPath = clip;
      return plate;
    }),
  );
}

/** The parts of GSAP the story uses. */
export type StoryMotion = {
  gsap: Pick<Motion["gsap"], "context" | "fromTo">;
  ScrollTrigger: Pick<
    Motion["ScrollTrigger"],
    "create" | "refresh" | "addEventListener" | "removeEventListener"
  >;
  SplitText: Pick<Motion["SplitText"], "create">;
};

export type StoryOptions = {
  /** The page's main element: every chapter and title sits inside it. */
  root: HTMLElement;
  bridge?: Pick<
    StoryBridge,
    "setStory" | "setStage" | "setPasses" | "setVeil" | "onEgg"
  >;
  calm?: Pick<CalmStore, "getSnapshot" | "subscribe">;
  /** The screen's height, read on every scroll frame. */
  view?: Pick<Window, "innerHeight">;
  fonts?: Pick<FontFaceSet, "ready"> | null;
  /**
   * The page's layout for the field: stages and text (story-stage.ts), and
   * the pass viewer with its frame (story-passes.ts).
   */
  measure?: () => PageLayout & Partial<PassLayout>;
  /**
   * The live strips as the screen shows them now, read on every scroll
   * frame while the field holds the mark in them (story-passes.ts).
   */
  passes?: () => readonly PassCard[];
  /**
   * The making-of stage: the pass viewer's frame as the screen shows it now,
   * while enough of it is on it, or wherever it is while the field lets go
   * (story-passes.ts, FRAME_SHARE).
   */
  frame?: (leaving: boolean) => Stage | undefined;
  /** The tier the field runs on: plates and the open veil need a live one. */
  tier?: Pick<TierStore, "getSnapshot" | "subscribe">;
  /**
   * How far the study row's frame is lifted by its hover now, px (frameLift,
   * story-stage.ts), read for the row in view when the stages are sent.
   */
  rowLift?: (row: number) => number;
};

/**
 * A study frame's lift and a strip opening start and end with these
 * (REQ-MOT-04, REQ-ENG-09).
 */
const MOVE_EVENTS = ["transitionrun", "transitionend", "transitioncancel"];

type Trigger = ReturnType<StoryMotion["ScrollTrigger"]["create"]>;
type Split = ReturnType<StoryMotion["SplitText"]["create"]>;
type Context = ReturnType<StoryMotion["gsap"]["context"]>;

// gsap.context does not restore the page's current context when its
// function throws (gsap-core.js 3.15.1, Context.add), so every animation made
// later anywhere on the page would land in the failed one. The function
// given to it therefore never throws: the error is kept and thrown again once
// the context has returned.
function contained(run: () => void) {
  const state: { failure?: { error: unknown } } = {};
  const body = () => {
    try {
      run();
    } catch (error) {
      state.failure = { error };
    }
  };
  const rethrow = () => {
    if (state.failure) throw state.failure.error;
  };
  return { body, rethrow };
}

/**
 * Starts the scroll story on the home page and returns its teardown.
 *
 * One ScrollTrigger per chapter maps the scroll position to the chapter at the
 * middle of the viewport and how far through it the page is, and sends that to
 * the field through the story bridge (REQ-SCR-01). The stages go the same way,
 * through setStage only (REQ-ENG-03): measured from the layout on every
 * refresh, and while the work chapter is on screen the work stage again on
 * every scroll frame, so each study's shape forms inside its row's frame and
 * moves with it. While most of the making-of's frame is on the screen it is
 * the making-of stage, where the field forms the T7 mark (mark-hold.ts); the
 * rest of the time any of it is on the screen it is the same stage marked as
 * leaving, so a mark on its way out goes with it. All that time its live
 * strips' corners go through setPasses, so each pass draws inside its strip,
 * the particles going in included (REQ-ENG-09). Nothing is pinned or snapped,
 * and scrolling keeps its native speed (REQ-SCR-02). Chapter titles below the
 * fold rise into view once; in calm mode or under reduced motion they fade in
 * whole instead (REQ-SCR-05, REQ-A11Y-03).
 *
 * The teardown reverts every animation and split, kills every trigger,
 * removes every listener and takes the passes off the field (REQ-SCR-04).
 * If setting up fails part way, the same teardown runs before the error is
 * passed on, so no text stays hidden (REQ-CNT-01).
 */
export function startStory(
  motion: StoryMotion,
  options: StoryOptions,
): () => void {
  const { gsap, ScrollTrigger, SplitText } = motion;
  const {
    root,
    bridge = storyBridge,
    calm = calmStore,
    view = window,
    fonts = "fonts" in document ? document.fonts : null,
    measure = () => ({
      ...measureLayout(root, window),
      ...measurePassLayout(root, window),
    }),
    passes = () => measurePassCards(root, window),
    frame = (leaving) => measureFrameStage(root, window, leaving),
    tier = tierStore,
  } = options;
  const { chapters, steps, titles } = readStoryElements(root);
  const rowLift =
    options.rowLift ??
    ((row: number) => {
      const frame = steps[row]?.querySelector('[data-stage="frame"]');
      return frame ? frameLift(frame, window) : 0;
    });

  const chapterTriggers: Array<{ chapter: ChapterId; trigger: Trigger }> = [];
  const stepTriggers: Trigger[] = [];
  const revealTriggers: Trigger[] = [];
  const splits: Split[] = [];
  // Titles that need nothing more: revealed, or already in view at the start.
  const settled = new Set<HTMLElement>();
  let context: Context | null = null;
  let revealContext: Context | null = null;
  let unsubscribeCalm: (() => void) | null = null;
  let isCalm = false;
  let last: StoryState | null = null;
  // Each trigger measures itself as it is created, so nothing is sent until
  // every chapter has its trigger.
  let isReady = false;
  let isStopped = false;
  let sentStages: Stages | null = null;
  // The strips last sent; null while none of the frame is on the screen.
  let sentPasses: readonly PassCard[] | null = null;
  // The making-of's frame while any of it is on the screen, marked leaving
  // unless the field holds the T7 mark in it.
  let makingStage: Stage | undefined;
  let resizeObserver: ResizeObserver | null = null;
  let resizeFrame = 0;
  let lastHeights = "";
  let layout: (PageLayout & Partial<PassLayout>) | null = null;
  let plateLayer: HTMLElement | null = null;
  let unsubscribeTier: (() => void) | null = null;
  let remeasureTimer: ReturnType<typeof setTimeout> | null = null;
  // The chapter in view, kept before the story itself is sent.
  let inView: ChapterId | null = null;
  const viewer = root.querySelector("[data-pass-viewer]");
  const hold = createMarkHold({
    mark: (state) => {
      if (state === null) viewer?.removeAttribute(DRAWN_ATTRIBUTE);
      else viewer?.setAttribute(DRAWN_ATTRIBUTE, state);
    },
    onRelease: () => sendPasses(currentPosition()),
  });
  const unsubscribeEggs = bridge.onEgg((egg) =>
    hold.interrupt(EGG_SECONDS[egg] * 1000),
  );
  // The study frames whose hover lift is moving now and the strips opening
  // or closing, and the frame loop that follows them (REQ-MOT-04,
  // REQ-ENG-09).
  const moving = new Set<EventTarget>();
  let moveFrame = 0;

  function currentPosition(): number {
    return chapterTriggers[0]?.trigger.scroll() ?? 0;
  }

  function stepSpans(): Span[] {
    return stepTriggers.map(({ start, end }) => ({ start, end }));
  }

  // The stages at a scroll position: the dot keeps its place, and the work
  // stage is the frame of the row in view where the screen shows it. Sent only
  // when they moved (sameStages).
  function sendStages(position: number, steps: Span[] = stepSpans()) {
    if (layout === null || isStopped) return;
    const row = rowInView(position, steps);
    const placed = stagesAt(layout, {
      position,
      height: view.innerHeight,
      row,
      calm: isCalm,
      lift: isCalm ? 0 : rowLift(row),
    });
    const next: Stages =
      makingStage === undefined
        ? placed
        : { ...placed, "making-of": makingStage };
    if (sameStages(sentStages, next)) return;
    sentStages = next;
    bridge.setStage(next);
  }

  // The making-of's stage and its live strips (REQ-ENG-09), read from the page
  // on every scroll frame while any of the frame is on the screen, since the
  // field's canvas is fixed and the frame moves with the page. The strips go
  // to the field for all of that time, with calm off and a pass to draw live,
  // so a live strip shows its pass of whatever the field is doing behind it
  // and is never a hole. The stage goes with them. The mark forms in it only
  // while most of the frame is on the screen in the making-of chapter, and
  // beside a picture for a moment after that (mark-hold.ts); the rest of the
  // time it is marked leaving, so a mark that lets go rides out with its frame
  // instead of staying behind on the screen. Where the live passes themselves
  // are gone (calm, another tier, a lost device) the strips' own covers are
  // back already, and the hold is dropped. The stages go out once, with the
  // work stage when the caller has moved that too. Each is sent only when it
  // moved (sameStages, samePasses).
  function sendPasses(
    position: number,
    stagesMoved = false,
    steps: Span[] = stepSpans(),
  ) {
    if (layout === null || isStopped) return;
    const canHold =
      !isCalm && isViewerNear(layout.viewer, position, view.innerHeight);
    const place = canHold ? frame(true) : undefined;
    const isSeen =
      place !== undefined && Math.abs(place.y) < 1 + place.halfHeight;
    const read = isSeen ? passes() : [];
    const stood = isSeen && inView === "making-of" ? frame(false) : undefined;
    const hasPicture = read.length < PASSES.length;
    if (read.length > 0) hold.update(stood !== undefined, hasPicture);
    else hold.drop();
    const isHeld = hold.isHeld();
    let stage: Stage | undefined;
    if (isHeld) stage = place;
    else if (isSeen && read.length > 0) stage = { ...place, leaving: true };
    const makingMoved = !sameMaking(makingStage, stage);
    if (makingMoved) makingStage = stage;
    if (makingMoved || stagesMoved) sendStages(position, steps);
    openVeilFor(inView);
    const next = read.length > 0 ? read : null;
    if (samePasses(sentPasses, next)) return;
    sentPasses = next;
    bridge.setPasses(next);
  }

  // A row's frame lifts 4 px on hover and focus (study-row.tsx); the work
  // stage rises with it on every frame of the lift's transition, so the
  // live shape keeps inside its frame (REQ-MOT-04). Only the frame's
  // translate counts; calm never lifts it. A strip of the pass viewer opens
  // and closes over a transition of its width, and the field follows every
  // strip the same way, so no pass ever draws outside its own (REQ-ENG-09).
  function isFollowed(event: Event): boolean {
    if (!("propertyName" in event) || !(event.target instanceof Element)) {
      return false;
    }
    return (
      (event.propertyName === "translate" &&
        event.target.matches('[data-stage="frame"]')) ||
      (event.propertyName === "width" &&
        event.target.matches("[data-pass-strip]"))
    );
  }

  function followMoves() {
    moveFrame = 0;
    if (isStopped) return;
    sendPasses(currentPosition(), true);
    if (moving.size > 0) moveFrame = requestAnimationFrame(followMoves);
  }

  function onMoving(event: Event) {
    if (!isFollowed(event) || event.target === null) return;
    if (event.type === "transitionrun") moving.add(event.target);
    else moving.delete(event.target);
    // One more frame after the last ends, where it came to rest.
    if (moveFrame === 0) moveFrame = requestAnimationFrame(followMoves);
  }

  function sameMaking(a: Stage | undefined, b: Stage | undefined): boolean {
    if (a === undefined || b === undefined) return a === b;
    return sameStages({ "making-of": a }, { "making-of": b });
  }

  // The page's height changes without a resize: the pass viewer's words fold
  // into one panel once the page's script runs; late images and fonts move
  // text; the footer's Sound panel opens and closes in the page's flow,
  // outside main, and the plates over the footer's words must move with them
  // (D-180). So main and the body are both watched, and every trigger is
  // then measured again, once per frame at most. The plates' own layer is
  // out of the flow, so it never changes the body's height.
  function watchHeight() {
    if (typeof ResizeObserver === "undefined") return;
    const body = root.ownerDocument.body;
    const heights = () =>
      `${root.getBoundingClientRect().height} ${body.getBoundingClientRect().height}`;
    resizeObserver = new ResizeObserver(() => {
      const now = heights();
      if (now === lastHeights || resizeFrame !== 0) return;
      lastHeights = now;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        if (!isStopped) ScrollTrigger.refresh();
      });
    });
    lastHeights = heights();
    resizeObserver.observe(root);
    resizeObserver.observe(body);
  }

  // Any part of the work chapter is on screen: its top is above the
  // screen's bottom and its bottom below the screen's top. A chapter span
  // runs from its top at the screen's middle to its bottom there.
  function isWorkInView(position: number): boolean {
    const work = chapterTriggers.find(({ chapter }) => chapter === "work");
    if (work === undefined) return false;
    const half = view.innerHeight / 2;
    return (
      position > work.trigger.start - half && position < work.trigger.end + half
    );
  }

  // Reads every trigger at once, so the order in which ScrollTrigger calls
  // them never matters. ScrollTrigger refreshes every trigger before it
  // updates any, and announces the end of a refresh, so positions are never
  // half updated.
  function report() {
    const first = chapterTriggers[0];
    if (!isReady || isStopped || first === undefined) return;
    const position = first.trigger.scroll();
    const steps = stepSpans();
    const next = resolveStory(
      position,
      chapterTriggers.map(({ chapter, trigger }) => ({
        chapter,
        start: trigger.start,
        end: trigger.end,
      })),
      steps,
      view.innerHeight,
    );
    inView = next?.chapter ?? null;
    // While the work chapter is on screen every scroll frame moves its
    // stage, so the shape follows its frame; the engine takes a small move
    // at once and glides over a jump to the next row (REQ-SCR-05). The stage
    // goes first, so a new study already has its frame. In calm the stage
    // does not move with the scroll, so nothing is sent (REQ-A11Y-03).
    sendPasses(position, isWorkInView(position), steps);
    if (next === null || sameStory(last, next)) return;
    last = next;
    bridge.setStory(next.chapter, next.progress);
  }

  // The contact chapter's sky opens the veil and darkens the plates to
  // match (story-veil.ts, veilFor), and so does the making-of while the
  // field holds the mark, so the mark is as bright there as in its pictures:
  // darker plates first, then the veil; leaving it, the veil closes first
  // and the plates lighten once it has.
  let openVeil = false;
  let plateTimer: ReturnType<typeof setTimeout> | null = null;
  function openVeilFor(chapter: ChapterId | null) {
    const isOpen = isVeilOpen(chapter, hold.isHeld());
    if (plateLayer === null || isOpen === openVeil) return;
    openVeil = isOpen;
    const { veil, plate } = veilFor(isOpen);
    const layer = plateLayer;
    if (plateTimer !== null) clearTimeout(plateTimer);
    plateTimer = null;
    if (isOpen) {
      layer.style.setProperty("--plate-alpha", String(plate));
      bridge.setVeil(veil);
      return;
    }
    bridge.setVeil(veil);
    plateTimer = setTimeout(() => {
      plateTimer = null;
      layer.style.setProperty("--plate-alpha", String(plate));
    }, VEIL_FADE_MS);
  }

  // Tier 3's still keeps its own veil, so it shows no plates either.
  function showPlates() {
    const { tier: live } = tier.getSnapshot();
    if (plateLayer !== null) plateLayer.hidden = live !== 1 && live !== 2;
  }

  // A new layout moves the dot, the frames and the page's text. The plates
  // are laid before the veil opens, and again for each new layout.
  function remeasure() {
    if (isStopped) return;
    layout = measure();
    sendStages(currentPosition());
    const blocks = plates(
      layout.lines,
      layout.width > 0 ? layout.width : undefined,
      layout.end,
    );
    // The study frames and the making-of's frame show the field and hold no
    // text but tags on grounds of their own, so the plates keep clear.
    const frames = [
      ...layout.frames.flatMap((frame) => (frame === null ? [] : [frame])),
      ...(layout.faces ?? []),
    ];
    const clear = clearAreas(frames, layout.lines);
    if (plateLayer === null) {
      plateLayer = createPlateLayer(root.ownerDocument);
      showPlates();
      drawPlates(plateLayer, blocks, clear);
      openVeil = isVeilOpen(last?.chapter ?? null, hold.isHeld());
      const { veil, plate } = veilFor(openVeil);
      plateLayer.style.setProperty("--plate-alpha", String(plate));
      bridge.setVeil(veil);
    } else {
      drawPlates(plateLayer, blocks, clear);
    }
    sendPasses(currentPosition());
  }

  // After every refresh the layout is read again, then the story sent.
  function onRefresh() {
    remeasure();
    report();
  }

  // Some text arrives after the layout was read: the field's note and the
  // tier readouts get their words once the field is ready, and the note
  // comes and goes with calm. No refresh follows, so the plates are laid
  // again on the next task, once React has drawn the words; without it
  // that text would sit on the open veil (REQ-A11Y-06).
  function remeasureSoon() {
    if (isStopped || remeasureTimer !== null) return;
    remeasureTimer = setTimeout(() => {
      remeasureTimer = null;
      remeasure();
    }, 0);
  }

  // Both start hidden at once (lazy: false), not on GSAP's next tick, so a
  // reveal set up while calm changes can never miss its start.
  function rise(title: HTMLElement) {
    const split = SplitText.create(title, { type: "words", mask: "words" });
    splits.push(split);
    return gsap.fromTo(
      split.words,
      { yPercent: 100, opacity: 0 },
      { yPercent: 0, opacity: 1, ...TITLE_REVEAL, paused: true, lazy: false },
    );
  }

  function fade(title: HTMLElement) {
    return gsap.fromTo(
      title,
      { opacity: 0 },
      { opacity: 1, ...TITLE_FADE, paused: true, lazy: false },
    );
  }

  // The line under a title, marked data-story-intro in the same section. It
  // stays hidden while its title is, so it never shows first.
  function introOf(title: HTMLElement): HTMLElement | null {
    return (
      title
        .closest("section")
        ?.querySelector<HTMLElement>("[data-story-intro]") ?? null
    );
  }

  function introFade(intro: HTMLElement) {
    return gsap.fromTo(
      intro,
      { opacity: 0 },
      {
        opacity: 1,
        ...(isCalm ? TITLE_FADE : INTRO_REVEAL),
        paused: true,
        lazy: false,
      },
    );
  }

  function clearReveals() {
    revealContext?.revert();
    revealContext = null;
    for (const trigger of revealTriggers.splice(0)) trigger.kill();
    for (const split of splits.splice(0)) split.revert();
  }

  // Run again when calm changes, for the titles still waiting. Reverting
  // first shows every waiting title whole, so a switch never leaves one
  // hidden.
  function buildReveals() {
    clearReveals();
    if (context === null) return;
    const pending = titles.filter((title) => {
      if (settled.has(title)) return false;
      if (isReached(title.getBoundingClientRect().top, view.innerHeight)) {
        settled.add(title);
        return false;
      }
      return true;
    });
    if (pending.length === 0) return;

    const reveals = contained(() => {
      for (const title of pending) {
        const reveal = isCalm ? fade(title) : rise(title);
        const intro = introOf(title);
        const trailing = intro === null ? null : introFade(intro);
        revealTriggers.push(
          ScrollTrigger.create({
            trigger: title,
            start: REVEAL_START,
            once: true,
            onEnter: () => {
              settled.add(title);
              reveal.play();
              trailing?.play();
            },
          }),
        );
      }
    });
    // Made inside the main context, so reverting that reverts this too.
    context.add(() => {
      revealContext = gsap.context(reveals.body, root);
    });
    reveals.rethrow();
  }

  function stop() {
    if (isStopped) return;
    isStopped = true;
    unsubscribeCalm?.();
    unsubscribeCalm = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    for (const type of MOVE_EVENTS) root.removeEventListener(type, onMoving);
    if (moveFrame !== 0) cancelAnimationFrame(moveFrame);
    moveFrame = 0;
    moving.clear();
    unsubscribeEggs();
    hold.stop();
    if (resizeFrame !== 0) cancelAnimationFrame(resizeFrame);
    resizeFrame = 0;
    makingStage = undefined;
    ScrollTrigger.removeEventListener("refresh", onRefresh);
    unsubscribeTier?.();
    unsubscribeTier = null;
    if (remeasureTimer !== null) clearTimeout(remeasureTimer);
    remeasureTimer = null;
    if (plateTimer !== null) clearTimeout(plateTimer);
    plateTimer = null;
    // The field draws no pass once the page has gone.
    if (sentPasses !== null) {
      sentPasses = null;
      bridge.setPasses(null);
    }
    // The field outside the story keeps its own veil, closed before the
    // plates go.
    if (plateLayer !== null) {
      bridge.setVeil(null);
      plateLayer.remove();
      plateLayer = null;
    }
    layout = null;
    clearReveals();
    context?.revert();
    context = null;
    for (const { trigger } of chapterTriggers.splice(0)) trigger.kill();
    for (const trigger of stepTriggers.splice(0)) trigger.kill();
  }

  try {
    const story = contained(() => {
      for (const { chapter, element } of chapters) {
        chapterTriggers.push({
          chapter,
          trigger: ScrollTrigger.create({
            trigger: element,
            start: "top center",
            end: "bottom center",
            onUpdate: report,
          }),
        });
      }
      for (const element of steps) {
        stepTriggers.push(
          ScrollTrigger.create({
            trigger: element,
            start: "top center",
            end: "bottom center",
          }),
        );
      }
    });
    context = gsap.context(story.body, root);
    story.rethrow();

    // Subscribing first: the store reads the system setting again when its
    // first listener arrives.
    unsubscribeCalm = calm.subscribe(() => {
      const next = calm.getSnapshot().calm;
      if (isStopped || next === isCalm) return;
      isCalm = next;
      // Calm holds the work stage still; motion lets it follow the frame.
      sendStages(currentPosition());
      remeasureSoon();
      try {
        buildReveals();
      } catch {
        // The titles still waiting stay whole and visible, with no reveal.
        clearReveals();
      }
    });
    isCalm = calm.getSnapshot().calm;
    buildReveals();

    ScrollTrigger.addEventListener("refresh", onRefresh);
    watchHeight();
    for (const type of MOVE_EVENTS) root.addEventListener(type, onMoving);
    unsubscribeTier = tier.subscribe(() => {
      showPlates();
      remeasureSoon();
    });
    isReady = true;
    ScrollTrigger.refresh();
    // Whatever is in view now, sent at once.
    remeasure();
    report();
  } catch (error) {
    stop();
    throw error;
  }

  // Late fonts change line heights, and with them every position.
  void fonts?.ready.then(() => {
    if (!isStopped) ScrollTrigger.refresh();
  });

  return stop;
}

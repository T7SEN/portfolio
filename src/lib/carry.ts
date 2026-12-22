import { LOADER_ATTRIBUTE } from "@/components/loader/loader-config";
import { CARRY_REFORM_MS, CARRY_SCATTER_MS } from "@/engine/story";
import type { CarryMove, CarryTitle, Stage } from "@/engine/types";

import { calmStore, type CalmStore } from "./calm-store";
import { isFieldRoute } from "./field-routes";
import { studyOpening } from "./nav-direction";
import { storyBridge, type StoryBridge } from "./story-bridge";
import { tierStore, type TierSnapshot, type TierStore } from "./tier-store";

/**
 * Past each carry's length before the wrapper hides, so the field's last
 * frame on the new page is the carry's dark end.
 */
export const CARRY_MARGIN_MS = 100;

/**
 * The longest the field waits on a study page for its title to be measured
 * (carry-reform.ts, one frame after the page renders). A hidden tab renders
 * no frames, so the wait ends here and the field scatters instead.
 */
export const CARRY_AWAIT_MS = 500;

/** Tier 3's still, and the field in calm, fade out leaving home and in coming home. */
export const CARRY_FADE_MS = 300;

/**
 * When the study page's real title and picture start to fade in under a
 * re-form, from the moment it was sent, and over how long: the particles
 * have landed by 0.7 of CARRY_REFORM_MS and fade from 1,000 ms, as the
 * mockup of 21 Nov 2026 times it.
 */
export const CARRY_REVEAL_FROM_MS = 950;
export const CARRY_REVEAL_MS = 300;

/**
 * The veil over the field while it carries a move on a page without it,
 * reached with the new page's fade in rather than over the veil's own 0.7 s
 * fade, since the new page's text comes in over it. Measured headed on a
 * study page during a re-form (e2e/headed/contrast.spec.ts): the burst's
 * densest cells are the full glow colour, over which muted text reads 4.49
 * to 1 through 0.7, so the veil is a little stronger than the 0.7 of the
 * field's own pages (D-213, D-230).
 */
export const CARRY_VEIL = 0.72;

/**
 * The veil reaches CARRY_VEIL in step with the new page's fade in (the view
 * transition's 0.21 s after 0.15 s, globals.css), so the burst leaves the
 * dot under the page's own veil and each word is over the full veil once it
 * shows (T7SEN's answer 61).
 */
export const CARRY_VEIL_DELAY_MS = 150;
export const CARRY_VEIL_IN_MS = 210;

/**
 * What became of a carry asked for, so the caller acts only on what
 * happened (A14). still: the field is tier 3's picture. calm: calm mode or
 * reduced motion holds it still. not-drawn: no live tier is on screen (none
 * chosen or drawn yet, the loader's cover up, or the tab hidden).
 */
export type CarryOutcome =
  { played: true } | { played: false; reason: "still" | "calm" | "not-drawn" };

export type CarryRequest = {
  /** Whether a carry would play now, sending nothing. */
  check(): CarryOutcome;
  /** Sends the move when one would play. */
  send(move: CarryMove): CarryOutcome;
  /** Ends any carry; always sent, since ending one is never wrong. */
  end(): void;
};

export type CarryRequestOptions = {
  tier?: Pick<TierStore, "getSnapshot">;
  calm?: Pick<CalmStore, "getSnapshot">;
  bridge?: Pick<StoryBridge, "carry">;
  /** The window whose loader cover and visibility count. */
  win?: () => Window | undefined;
};

/**
 * The request with its stores in hand; tests pass their own. Unlike a
 * ripple it plays on any route: the field carries the move onto a page
 * without it.
 */
export function createCarryRequest({
  tier = tierStore,
  calm = calmStore,
  bridge = storyBridge,
  win = () => (typeof window === "undefined" ? undefined : window),
}: CarryRequestOptions = {}): CarryRequest {
  function check(): CarryOutcome {
    const { tier: shown, ready } = tier.getSnapshot();
    if (shown === 3) return { played: false, reason: "still" };
    const view = win();
    const isCovered =
      view?.document.documentElement.getAttribute(LOADER_ATTRIBUTE) === "up";
    if (
      view === undefined ||
      shown === null ||
      !ready ||
      isCovered ||
      view.document.hidden
    ) {
      return { played: false, reason: "not-drawn" };
    }
    if (calm.getSnapshot().calm) return { played: false, reason: "calm" };
    return { played: true };
  }

  return {
    check,
    send(move) {
      const outcome = check();
      if (outcome.played) bridge.carry(move);
      return outcome;
    },
    end: () => bridge.carry(null),
  };
}

/**
 * How the field leaves home for another route (REQ-MOT-02, REQ-MOT-03).
 * reform: a study opened from home on a live tier re-forms into its title
 * and picture. scatter: any other page on a live tier. fade: tier 3's still,
 * or calm, fades out. null: the move does not leave home, or nothing is
 * drawn there yet, so the wrapper hides at once as before P6.5.
 */
export type LeavePlan = "reform" | "scatter" | "fade";

export function planLeave(
  from: string,
  to: string,
  tier: Pick<TierSnapshot, "tier" | "ready">,
  calm: boolean,
): LeavePlan | null {
  if (!isFieldRoute(from) || isFieldRoute(to)) return null;
  if (!tier.ready || tier.tier === null) return null;
  if (calm || tier.tier === 3) return "fade";
  return studyOpening(from, to, tier.tier, calm) === "reform"
    ? "reform"
    : "scatter";
}

/**
 * What keeps the field's wrapper shown on a page without the field.
 * scatter and reform: that carry plays. await: the field waits for the
 * study page's title to be measured. fade: the still or the calm field
 * fades out.
 */
export type CarryHold = "scatter" | "await" | "reform" | "fade";

/** The holds in which the live field carries the move. */
export function isLiveCarry(hold: CarryHold | null): boolean {
  return hold === "scatter" || hold === "await" || hold === "reform";
}

export type CarrySnapshot = {
  readonly hold: CarryHold | null;
  /** One per move away from home, so a late measurement is ignored. */
  readonly id: number;
};

/** Where a re-form lands, measured from the study page. */
export type CarryTarget = { title: CarryTitle; picture: Stage | null };

export type CarryStore = {
  getSnapshot(): CarrySnapshot;
  getServerSnapshot(): CarrySnapshot;
  subscribe(listener: () => void): () => void;
  /**
   * The page moved from one route to another. Leaving home starts a hold
   * by planLeave; coming home after a carry sends the gather; a move during
   * a hold ends it: away, with carry(null), home, with the gather, which
   * takes the particles from where they are.
   */
  move(from: string, to: string): void;
  /**
   * The study page's measurement for the hold awaited under id, or null
   * when it has nothing to land in, which scatters the field instead. True
   * when the re-form plays.
   */
  reform(id: number, target: CarryTarget | null): boolean;
  /** Ends any hold and forgets that a carry was sent; sends nothing. */
  reset(): void;
};

export type CarryClock = {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type CarryStoreOptions = {
  request?: CarryRequest;
  tier?: Pick<TierStore, "getSnapshot" | "subscribe">;
  calm?: Pick<CalmStore, "getSnapshot" | "subscribe">;
  clock?: CarryClock;
};

const browserClock: CarryClock = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const IDLE: CarrySnapshot = Object.freeze({ hold: null, id: 0 });

/**
 * The page's side of the carry, with no React import: the engine host and
 * the study page's measurement read it through useSyncExternalStore. The
 * engine sends nothing back when a move ends, so every hold is timed by
 * the lengths in src/engine/story.ts on the wall clock; a timer runs in a
 * hidden tab too, so nothing waits on a frame alone. Calm turned on, a tier
 * chosen or a device lost ends the engine's side early, so a carry that was
 * sent ends here with it.
 */
export function createCarryStore({
  request = createCarryRequest(),
  tier = tierStore,
  calm = calmStore,
  clock = browserClock,
}: CarryStoreOptions = {}): CarryStore {
  let snapshot = IDLE;
  let timer: unknown = null;
  let stopWatching: (() => void) | null = null;
  // A scatter or a re-form was sent since home last showed the field.
  let carried = false;
  const listeners = new Set<() => void>();

  function set(hold: CarryHold | null, id = snapshot.id) {
    if (hold === snapshot.hold && id === snapshot.id) return;
    snapshot = { hold, id };
    for (const listener of [...listeners]) listener();
  }

  function stopHold() {
    stopWatching?.();
    stopWatching = null;
    if (timer === null) return;
    clock.clearTimeout(timer);
    timer = null;
  }

  // The timer is set before listeners hear of the hold, since one may answer
  // at once (the study page with no title) and start the next hold.
  function hold(kind: CarryHold, ms: number, id: number, then: () => void) {
    stopHold();
    timer = clock.setTimeout(() => {
      timer = null;
      then();
    }, ms);
    set(kind, id);
  }

  // The wrapper hides and the field, paused there, is put back on the story,
  // so it never comes back showing a carry's held end.
  function finish() {
    stopHold();
    request.end();
    set(null);
  }

  // The field no longer carries the move: calm's still, another tier's
  // field or no field at all would show behind the new page.
  function watch(kind: CarryHold) {
    // A listener may have moved on as the hold was set.
    if (snapshot.hold !== kind) return;
    const check = () => {
      const { tier: shown, ready } = tier.getSnapshot();
      const isLive = ready && shown !== null && shown !== 3;
      if (!isLive || calm.getSnapshot().calm) finish();
    };
    const stops = [tier.subscribe(check), calm.subscribe(check)];
    stopWatching = () => stops.forEach((stop) => stop());
  }

  function scatter(id: number) {
    if (!request.send({ type: "scatter" }).played) {
      stopHold();
      set(null);
      return;
    }
    carried = true;
    hold("scatter", CARRY_SCATTER_MS + CARRY_MARGIN_MS, id, finish);
    watch("scatter");
  }

  function leave(from: string, to: string) {
    const plan = planLeave(
      from,
      to,
      tier.getSnapshot(),
      calm.getSnapshot().calm,
    );
    const id = snapshot.id + 1;
    if (plan === "fade") {
      hold("fade", CARRY_FADE_MS + CARRY_MARGIN_MS, id, () => set(null));
    } else if (plan === "scatter") {
      scatter(id);
    } else if (plan === "reform" && request.check().played) {
      hold("await", CARRY_AWAIT_MS, id, () => scatter(id));
    }
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => IDLE,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    move(from, to) {
      if (from === to) return;
      const current = snapshot.hold;
      const isSent = current === "scatter" || current === "reform";
      if (current !== null) {
        stopHold();
        if (isSent && !isFieldRoute(to)) request.end();
        set(null);
      }
      if (isFieldRoute(to)) {
        const gathers =
          carried &&
          !isFieldRoute(from) &&
          request.send({ type: "gather" }).played;
        // Refused (the tab was hidden just then), the carry it was to take
        // over would hold its dark end on the home page.
        if (isSent && !gathers) request.end();
        carried = false;
        return;
      }
      if (current === null) leave(from, to);
    },

    reform(id, target) {
      if (snapshot.hold !== "await" || snapshot.id !== id) return false;
      if (target === null) {
        scatter(id);
        return false;
      }
      const outcome = request.send({
        type: "reform",
        title: target.title,
        picture: target.picture,
      });
      if (!outcome.played) {
        stopHold();
        set(null);
        return false;
      }
      carried = true;
      hold("reform", CARRY_REFORM_MS + CARRY_MARGIN_MS, id, finish);
      watch("reform");
      return true;
    },

    reset() {
      stopHold();
      carried = false;
      set(null);
    },
  };
}

export const carryStore = createCarryStore();

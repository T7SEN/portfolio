import { LOADER_ATTRIBUTE } from "@/components/loader/loader-config";

import { calmStore, type CalmStore } from "./calm-store";
import { isFieldRoute } from "./field-routes";
import { storyBridge, type StoryBridge } from "./story-bridge";
import { tierStore, type TierStore } from "./tier-store";

/**
 * What became of a ripple asked for (REQ-FORM-05), so whoever asked says
 * only what happened (A14): played, or why not. no-field: this route has no
 * field behind it. still: the field is tier 3's picture. not-drawn: a live
 * tier is not on screen now (none chosen or drawn yet, the loader's cover
 * up, or the tab hidden, where the engine holds the field paused). calm:
 * calm mode or reduced motion holds it still.
 */
export type RippleOutcome =
  | { played: true }
  | { played: false; reason: "no-field" | "still" | "calm" | "not-drawn" };

export type RippleRequestOptions = {
  tier?: Pick<TierStore, "getSnapshot">;
  calm?: Pick<CalmStore, "getSnapshot">;
  bridge?: Pick<StoryBridge, "ripple">;
  /** The window whose route, loader cover and visibility count. */
  win?: () => Window | undefined;
};

/** The request with its stores in hand; tests pass their own. */
export function createRippleRequest({
  tier = tierStore,
  calm = calmStore,
  bridge = storyBridge,
  win = () => (typeof window === "undefined" ? undefined : window),
}: RippleRequestOptions = {}): () => RippleOutcome {
  return () => {
    const view = win();
    if (view === undefined || !isFieldRoute(view.location.pathname)) {
      return { played: false, reason: "no-field" };
    }
    const { tier: shown, ready } = tier.getSnapshot();
    if (shown === 3) return { played: false, reason: "still" };
    const isCovered =
      view.document.documentElement.getAttribute(LOADER_ATTRIBUTE) === "up";
    // The engine pauses the field in a hidden tab and would ignore the
    // ripple there; the page reads the same fact, so it never says a ripple
    // ran that did not.
    if (shown === null || !ready || isCovered || view.document.hidden) {
      return { played: false, reason: "not-drawn" };
    }
    if (calm.getSnapshot().calm) return { played: false, reason: "calm" };
    bridge.ripple();
    return { played: true };
  };
}

const request = createRippleRequest();

/**
 * Sends one ripple across the field when the live field is on screen: a
 * field route, tier 1 or 2 drawn with no loader cover over it, the tab in
 * view, calm off. The engine also ignores a ripple while another plays; one
 * is then on screen all the same, so it counts here as played.
 */
export function requestRipple(): RippleOutcome {
  return request();
}

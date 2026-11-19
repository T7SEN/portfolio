import { describe, expect, it, vi } from "vitest";

import type { Tier } from "@/engine/types";

import { FIELD_ROUTES } from "./field-routes";
import { createRippleRequest, requestRipple } from "./ripple";

/** The stores and the window a ripple request reads, all in the test's hand. */
function scene({
  pathname = "/",
  tier = 1 as Tier | null,
  ready = true,
  calm = false,
  cover = null as string | null,
  hidden = false,
} = {}) {
  const html = document.createElement("html");
  if (cover !== null) html.setAttribute("data-loader", cover);
  const view = {
    location: { pathname },
    document: { documentElement: html, hidden },
  } as unknown as Window;
  const ripple = vi.fn();
  const request = createRippleRequest({
    tier: {
      getSnapshot: () => ({
        tier,
        reason: null,
        ready,
        particles: null,
        look: null,
      }),
    },
    calm: { getSnapshot: () => ({ calm, system: false, chosen: calm }) },
    bridge: { ripple },
    win: () => view,
  });
  return { request, ripple };
}

describe("ripple requests", () => {
  it("REQ-FORM-05 on the home route with a live field drawn and calm off, one ripple is sent and counts as played", () => {
    for (const tier of [1, 2] as const) {
      const { request, ripple } = scene({ tier });
      expect(request()).toEqual({ played: true });
      expect(ripple).toHaveBeenCalledTimes(1);
    }
  });

  it("REQ-FORM-05 A14 on a route without the field nothing is sent and the reason is no-field, whatever the tier", () => {
    expect(FIELD_ROUTES).not.toContain("/contact");
    for (const pathname of ["/contact", "/work", "/privacy"]) {
      for (const tier of [1, 2, 3, null] as const) {
        const { request, ripple } = scene({ pathname, tier });
        expect(request()).toEqual({ played: false, reason: "no-field" });
        expect(ripple).not.toHaveBeenCalled();
      }
    }
  });

  it("REQ-FORM-05 with no window there is no field", () => {
    const ripple = vi.fn();
    const request = createRippleRequest({
      bridge: { ripple },
      win: () => undefined,
    });
    expect(request()).toEqual({ played: false, reason: "no-field" });
    expect(ripple).not.toHaveBeenCalled();
  });

  it("REQ-FORM-05 REQ-TIER-03 A14 tier 3's still sends nothing and says so, calm or not, drawn or not", () => {
    for (const calm of [false, true]) {
      for (const ready of [false, true]) {
        const { request, ripple } = scene({ tier: 3, calm, ready });
        expect(request()).toEqual({ played: false, reason: "still" });
        expect(ripple).not.toHaveBeenCalled();
      }
    }
  });

  it.each([
    ["no tier chosen yet", { tier: null, ready: false }],
    ["a tier not drawn yet", { tier: 1 as Tier, ready: false }],
    ["the loader's cover up", { cover: "up" }],
    [
      "the tab hidden, where the engine holds the field paused",
      { hidden: true },
    ],
  ])(
    "REQ-FORM-05 A14 with %s, nothing is sent and the reason is not-drawn",
    (_name, setting) => {
      const { request, ripple } = scene(setting);
      expect(request()).toEqual({ played: false, reason: "not-drawn" });
      expect(ripple).not.toHaveBeenCalled();
    },
  );

  it("REQ-FORM-05 a cover that has lifted no longer counts", () => {
    const { request } = scene({ cover: "done" });
    expect(request()).toEqual({ played: true });
  });

  it("REQ-FORM-05 REQ-A11Y-04 calm holds the field still, so no ripple is sent and the reason is calm", () => {
    const { request, ripple } = scene({ tier: 2, calm: true });
    expect(request()).toEqual({ played: false, reason: "calm" });
    expect(ripple).not.toHaveBeenCalled();
  });

  it("REQ-FORM-05 the checks run in the order route, tier, drawn, calm: the first that fails names the reason", () => {
    expect(scene({ pathname: "/work", tier: 3, calm: true }).request()).toEqual(
      { played: false, reason: "no-field" },
    );
    expect(scene({ tier: 3, ready: false, calm: true }).request()).toEqual({
      played: false,
      reason: "still",
    });
    expect(scene({ tier: 2, ready: false, calm: true }).request()).toEqual({
      played: false,
      reason: "not-drawn",
    });
  });

  it("REQ-FORM-05 the shared request reads the real stores: before any engine has reported, nothing has drawn", () => {
    expect(requestRipple()).toEqual({ played: false, reason: "not-drawn" });
  });
});

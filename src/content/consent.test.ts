import { describe, expect, it } from "vitest";

import { consentCopy, consentStateOf, type ConsentState } from "./consent";

// An en dash, an em dash, an exclamation mark or a spaced hyphen.
const DASH_OR_BANG = /[\u2013\u2014!]|\x20-\x20/;

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(strings);
  }
  return [];
}

const STATES: readonly ConsentState[] = ["on", "chosen", "dnt", "storage"];

describe("analytics consent words", () => {
  it("REQ-PRIV-01 the card says analytics are already on and offers the way out, never a question it has answered", () => {
    const { card } = consentCopy;
    // The small pill [T7SEN, 19 Nov 2026]: the state, then the way out.
    expect(card.label).toBe("Analytics on");
    expect(card.keep).toBe("Close");
    expect(card.turnOff).toBe("Turn off");
    expect(card.privacy).toEqual({ label: "Privacy", href: "/privacy" });
    expect(card.name.trim()).not.toBe("");
    // Opt-out: nothing on the card asks for leave that was not waited for.
    for (const text of strings(card)) {
      expect(text).not.toMatch(/\?|allow|consent|accept/i);
    }
  });

  it("REQ-PRIV-06 the footer's control names every state, and offers a press only where the visitor's choice decides", () => {
    for (const state of STATES) {
      expect(consentCopy.footer[state].status.trim()).not.toBe("");
    }
    expect(consentCopy.footer.on.status).toMatch(/on$/);
    expect(consentCopy.footer.on.action).toBe("Turn analytics off");
    expect(consentCopy.footer.chosen.status).toMatch(/off$/);
    expect(consentCopy.footer.chosen.action).toBe("Turn analytics on");
    // Either signal turns analytics off, so the words name both (A14).
    expect(consentCopy.footer.dnt.status).toContain("Do Not Track");
    expect(consentCopy.footer.dnt.status).toContain("Global Privacy Control");
    expect(consentCopy.footer.dnt.action).toBeNull();
    expect(consentCopy.footer.storage.status).toMatch(/blocks storage/);
    expect(consentCopy.footer.storage.action).toBeNull();
    const statuses = STATES.map((state) => consentCopy.footer[state].status);
    expect(new Set(statuses).size).toBe(STATES.length);
  });

  it("REQ-PRIV-06 the palette's row turns analytics off and on, shows each state and says why a press changed nothing", () => {
    const { palette } = consentCopy;
    expect(palette.turnOff).toBe("Turn analytics off");
    expect(palette.turnOn).toBe("Turn analytics on");
    expect(Object.keys(palette.values).sort()).toEqual([...STATES].sort());
    expect(palette.values.on).toBe("On");
    for (const state of ["chosen", "dnt", "storage"] as const) {
      expect(palette.values[state]).toMatch(/^Off/);
    }
    expect(palette.announce.off).toBe("Analytics off");
    expect(palette.announce.on).toBe("Analytics on");
    expect(palette.announce.dnt).toContain("Do Not Track");
    expect(palette.announce.dnt).toContain("Global Privacy Control");
    expect(palette.values.dnt).toContain("GPC");
    expect(palette.announce.storage).toMatch(/storage/);
  });

  it("REQ-PRIV-01 a snapshot of the consent store reads as one of the four states", () => {
    expect(consentStateOf({ analytics: "on", reason: null })).toBe("on");
    expect(consentStateOf({ analytics: "off", reason: "chosen" })).toBe(
      "chosen",
    );
    expect(consentStateOf({ analytics: "off", reason: "dnt" })).toBe("dnt");
    expect(consentStateOf({ analytics: "off", reason: "storage" })).toBe(
      "storage",
    );
    // On wins whatever the reason holds; an off with no reason is a choice.
    expect(consentStateOf({ analytics: "on", reason: "dnt" })).toBe("on");
    expect(consentStateOf({ analytics: "off", reason: null })).toBe("chosen");
  });

  it("REQ-HYG-06 no dash as punctuation and no exclamation mark", () => {
    const texts = strings(consentCopy);
    expect(texts.length).toBeGreaterThan(15);
    for (const text of texts) expect(text).not.toMatch(DASH_OR_BANG);
  });
});

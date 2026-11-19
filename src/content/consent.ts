import type { Link, Text } from "./types";

/**
 * What the analytics controls show for: on; off by the visitor's choice; off
 * because the browser sends Do Not Track or Global Privacy Control, which
 * the library honours alike, so the words name both (A14); off because this
 * browser blocks storage, so a choice could not be remembered.
 */
export type ConsentState = "on" | "chosen" | "dnt" | "storage";

/** The part of the consent store's snapshot the words depend on. */
type ConsentSnapshot = {
  analytics: "on" | "off";
  reason: null | "chosen" | "dnt" | "storage";
};

/** The state a snapshot stands for; an off with no reason reads as chosen. */
export function consentStateOf(snapshot: ConsentSnapshot): ConsentState {
  if (snapshot.analytics === "on") return "on";
  return snapshot.reason ?? "chosen";
}

/**
 * One state of the footer's control: the words it shows, and the press it
 * offers, or null where the visitor's choice is not the reason and a press
 * could change nothing.
 */
type FooterWords = { status: Text; action: Text | null };

export type ConsentCopy = {
  card: {
    /** The region's accessible name. */
    name: Text;
    /** The pill's words: the state, in mono capitals. */
    label: Text;
    /** The close button's name: it closes the card and leaves analytics on. */
    keep: Text;
    /** Turns analytics off and closes the card. */
    turnOff: Text;
    privacy: Link & { href: "/privacy" };
  };
  footer: Record<ConsentState, FooterWords>;
  palette: {
    /** The row's name, in Settings beside Calm mode. */
    label: Text;
    /** What a search may also type to find the row. */
    turnOff: Text;
    turnOn: Text;
    /** The value at the end of the row. */
    values: Record<ConsentState, Text>;
    /** Said in the palette's status line after the row runs. */
    announce: {
      off: Text;
      on: Text;
      /** Why the row changed nothing. */
      dnt: Text;
      storage: Text;
    };
  };
};

// The analytics words (phase P6, REQ-PRIV-01, REQ-PRIV-06). T7SEN chose
// opt-out, so analytics is already on when the card shows: the card says so
// and offers the way out, and never asks a question it has already answered.
// From 19 Nov 2026 the card is a small pill [T7SEN, "C · Small pill"]: the
// state, Privacy, Turn off and a close; what is counted and how is said on
// the privacy page.
export const consentCopy = {
  card: {
    name: "Analytics notice",
    label: "Analytics on",
    keep: "Close",
    turnOff: "Turn off",
    privacy: { label: "Privacy", href: "/privacy" },
  },
  footer: {
    on: { status: "Analytics on", action: "Turn analytics off" },
    chosen: { status: "Analytics off", action: "Turn analytics on" },
    dnt: {
      status:
        "Analytics off, as your browser sends Do Not Track or Global Privacy Control",
      action: null,
    },
    storage: {
      status: "Analytics off, as this browser blocks storage",
      action: null,
    },
  },
  palette: {
    label: "Analytics",
    turnOff: "Turn analytics off",
    turnOn: "Turn analytics on",
    values: {
      on: "On",
      chosen: "Off",
      dnt: "Off · Do Not Track or GPC",
      storage: "Off · storage blocked",
    },
    announce: {
      off: "Analytics off",
      on: "Analytics on",
      dnt: "Analytics stay off while your browser sends Do Not Track or Global Privacy Control.",
      storage:
        "Analytics stay off, because this browser blocks the storage a choice is kept in.",
    },
  },
} as const satisfies ConsentCopy;

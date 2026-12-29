import { consentCopy } from "./consent";
import { site } from "./site";
import type { Link, NonEmpty, Text } from "./types";

/**
 * How long an entry stays: local storage lasts between visits, session
 * storage for the tab, and a probe is written and removed in one step.
 */
export type StorageKind = "local" | "session" | "probe";

/** One entry the site itself keeps in the browser. */
export type StoredKey = {
  key: `portfolio:${string}`;
  kind: StorageKind;
  remembers: Text;
};

/** A part of the page, as the contents list names it. */
export type PrivacyPartId =
  | "analytics"
  | "turning-off"
  | "storage"
  | "contact-form"
  | "hosting"
  | "common-questions"
  | "questions";

export type PrivacyCopy = {
  /** The date the words were last checked against the site. */
  updated: { label: Text; date: Text; iso: `${number}-${number}-${number}` };
  /** What kind of page this is. */
  note: Text;
  /** Three cards at the top that answer what most readers ask first. */
  summary: {
    name: Text;
    cards: readonly [SummaryCard, SummaryCard, SummaryCard];
  };
  /** The list of the page's parts, a chip each on a phone. */
  contents: { name: Text; parts: NonEmpty<{ id: PrivacyPartId; label: Text }> };
  analytics: {
    title: Text;
    paragraphs: NonEmpty<Text>;
    off: { title: Text; lead: Text; ways: NonEmpty<Text> };
  };
  storage: {
    title: Text;
    paragraphs: NonEmpty<Text>;
    /** How long each kind of storage keeps an entry, shown beside its key. */
    kinds: Record<StorageKind, Text>;
    keys: NonEmpty<StoredKey>;
  };
  contact: { title: Text; paragraphs: NonEmpty<Text> };
  host: { title: Text; paragraphs: NonEmpty<Text> };
  common: { title: Text; items: NonEmpty<{ question: Text; answer: Text }> };
  questions: { title: Text; text: Text; link: Link };
};

/** One summary card: a short label, the answer's first words, then the rest. */
export type SummaryCard = { label: Text; lead: Text; text: Text };

// The privacy page (REQ-PRIV-07). Each line says what the site does and
// nothing more: no retention period, no legal claim. The page opens with
// three summary cards, then a contents list beside the parts, ending in
// common questions and a way to ask. A key added to the site is added to keys
// in the same change; the test reads the source for every key and fails
// otherwise.
export const privacy = {
  updated: {
    label: "Last updated",
    date: "29 December 2026",
    iso: "2026-12-29",
  },
  note: "This page is not legal advice.",
  summary: {
    name: "In short",
    cards: [
      {
        label: "Counted",
        lead: "Visits, clicks and session replays",
        text: ", through PostHog in the EU. Anything you type is hidden.",
      },
      {
        label: "Turn it off",
        lead: "Any time",
        text: ": the pill on a first visit, the footer, or Analytics in search (Ctrl K, or Command K on a Mac). Do Not Track or Global Privacy Control turns it off by itself.",
      },
      {
        label: "Messages",
        lead: "Sent as one email",
        text: " through Resend. Nothing is stored on the site.",
      },
    ],
  },
  contents: {
    name: "On this page",
    parts: [
      { id: "analytics", label: "Analytics" },
      { id: "turning-off", label: "Turning it off" },
      { id: "storage", label: "Your browser" },
      { id: "contact-form", label: "The contact form" },
      { id: "hosting", label: "Hosting" },
      { id: "common-questions", label: "Common questions" },
      { id: "questions", label: "Questions" },
    ],
  },
  analytics: {
    title: "Analytics",
    paragraphs: [
      "This site uses PostHog, on its EU cloud, to count visits and to record session replays. A replay shows how a visit moved through the pages. PostHog also gets an event each time you press a link or a button, change a form field or send a form. The event names the control, never what you typed. All of this starts on your first visit without asking first, soon after the page's first content, or on the home page once its loading screen has gone.",
      "In a replay, everything typed into a field is hidden. The lines that repeat what you typed, such as the thanks after a message is sent, are left out of the recording.",
      "A replay also records the messages in your browser's console, and the address and timing of the requests the page makes, so that a fault can be traced. It leaves out what those requests carry, including any message you send.",
      "PostHog also receives a short report about the particle field: which rendering tier your device got and why, and whether the renderer failed, with the browser family. It never holds the name of a graphics card.",
      "To tell one visit from the next, PostHog keeps two cookies of its own and its own entries in your browser's local and session storage. Turning analytics off adds one more entry, which records that choice.",
    ],
    off: {
      title: "Turning analytics off",
      lead: "You can turn analytics off at any time. Counting and recording stop at once, in every open tab of this site, and the choice is remembered in this browser.",
      ways: [
        `The pill shown on a first visit: ${consentCopy.card.turnOff}.`,
        "The analytics control in the footer of every page.",
        `The site's search (Ctrl K, or Command K on a Mac): ${consentCopy.palette.label}, under Settings.`,
        "Do Not Track or Global Privacy Control: while your browser sends either, analytics never starts and no pill shows.",
      ],
    },
  },
  storage: {
    title: "What the site keeps in your browser",
    paragraphs: [
      "The site itself sets no cookies. It keeps the entries below in your browser's storage, so your settings hold. They are read only by the page in your browser.",
      "If your browser blocks storage, a choice to turn analytics off could not be remembered, so analytics never starts.",
    ],
    kinds: {
      local: "Between visits",
      session: "Until the tab closes",
      probe: "Removed at once",
    },
    keys: [
      {
        key: "portfolio:calm",
        kind: "session",
        remembers: "That you turned calm mode on.",
      },
      {
        key: "portfolio:tier",
        kind: "session",
        remembers: "The quality tier you chose in the site's search.",
      },
      {
        key: "portfolio:sound",
        kind: "local",
        remembers: "Whether the background sound is on or off.",
      },
      {
        key: "portfolio:ticks",
        kind: "local",
        remembers: "Whether the interface sounds are on or off.",
      },
      {
        key: "portfolio:sound-hint",
        kind: "local",
        remembers: "That the sound hint was shown, so it shows once.",
      },
      {
        key: "portfolio:analytics",
        kind: "local",
        remembers: "That you turned analytics off.",
      },
      {
        key: "portfolio:analytics-probe",
        kind: "probe",
        remembers:
          "Nothing. It is written and removed on each load, to learn whether this browser can keep a choice.",
      },
      {
        key: "portfolio:analytics-card",
        kind: "local",
        remembers: "That you saw the analytics pill, so it stays closed.",
      },
    ],
  },
  contact: {
    title: "The contact form",
    paragraphs: [
      "The form sends who you are writing as, your name, your email address and your message to this site's server. The server checks them and hands them to Resend, a mail service, which delivers them to me as one email. Nothing is stored on the site: it has no database.",
      "Cloudflare Turnstile checks that the sender is a person. Its script and its frame load from Cloudflare where the form is on the page, and the server asks Cloudflare whether the check passed before any email is sent.",
      "I only use your details to reply. The site never sends an automatic email to your address.",
      "The server's own log of a send holds whether it worked and the kind of error, never what you wrote.",
    ],
  },
  host: {
    title: "Hosting",
    paragraphs: [
      "Vercel hosts this site and keeps logs of the requests it serves.",
    ],
  },
  common: {
    title: "Common questions",
    items: [
      {
        question: "Does turning analytics off change the site?",
        answer:
          "No. Every page, the field, the sound and the form work the same. Only the counting and the recording stop.",
      },
      {
        question: "What does a session replay show?",
        answer:
          "How a visit moved: the pages, the scrolling and the clicks. It also lists the browser's console messages and the requests the page made. Everything typed into a field is hidden, and the lines that repeat it are left out.",
      },
      {
        question: "Does the site sell or share what it collects?",
        answer:
          "No. The site shows no advertising and sells nothing about its visitors. The services this page names, PostHog, Cloudflare, Resend and Vercel, each do the one job described here.",
      },
      {
        question: "Is my message stored?",
        answer:
          "Not on this site, which has no database. It arrives as an email. Resend, which delivers it, keeps its own records under its own terms.",
      },
      {
        question: "Why does the form need Cloudflare?",
        answer:
          "To check that a person is sending, not a script. No message goes without that check; the email address on the contact page always works.",
      },
      {
        question: "Can I ask what you hold about me?",
        answer: `Yes. Write to ${site.email} and I will answer.`,
      },
    ],
  },
  questions: {
    title: "Questions",
    text: "If anything here is unclear, write to me.",
    link: { label: site.email, href: `mailto:${site.email}` },
  },
} as const satisfies PrivacyCopy;

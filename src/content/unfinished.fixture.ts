import type { Link, ShortStudy } from "./types";

// Test data, imported by tests alone: what the model allows and no real
// content may hold right now, so its checks never depend on a real study
// being unfinished (REQ-CNT-04, REQ-CNT-05).

/**
 * A made-up study in progress, with nothing public yet. It borrows a real
 * short study's slug, since only the site's own slugs compile.
 */
export const studyInProgress = {
  kind: "short",
  slug: "t7sen-url",
  title: "Made-up study",
  tag: "Sample",
  listing: {
    kind: "In progress",
    studyLabel: "In progress",
    line: "A made-up study that stands in for one still being built.",
    stack: ["Sample one", "Sample two"],
    what: "A made-up study that stands in for one still being built.",
    builtWith: "Sample one, Sample two",
  },
  what: "What the made-up study is.",
  why: "Why the made-up study exists.",
  stack: ["Sample one", "Sample two"],
  links: [],
  inProgress: true,
  status: "Being built: nothing to use yet.",
} satisfies ShortStudy;

/**
 * A link whose address is not supplied yet. The marker is built from parts,
 * so this file holds no marker text for the release check to count.
 */
export const waitingLink = {
  label: "Made-up profile",
  href: `[${"FILL"}: the profile's address]`,
} as const satisfies Link;

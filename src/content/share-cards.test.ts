import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { headlines } from "./hero";
import { studies, studyHref } from "./index";
import { pages } from "./pages";
import { firstSentence, shareCards, studyShareCard } from "./share-cards";

// An en dash, an em dash, an exclamation mark or a spaced hyphen.
const DASH_OR_BANG = /[\u2013\u2014!]|\x20-\x20/;
const MARKER = /\[(?:FILL|CONFIRM)/;

const PICTURES = [
  "home.png",
  "work.png",
  "making-of.png",
  "coup-online.png",
  "archelab.png",
  "t7sen-url.png",
  "systemseven.png",
  "about.png",
  "contact.png",
  "privacy.png",
  "v1.png",
];

const entries = Object.entries(shareCards);

describe("share cards", () => {
  it("REQ-SEO-02: gives every page a card, each study in the index included", () => {
    expect(Object.keys(shareCards).sort()).toEqual(
      [
        "/",
        "/work",
        ...studies.map((study) => studyHref(study.slug)),
        "/about",
        "/contact",
        "/privacy",
        "/v1",
      ].sort(),
    );
    for (const study of studies) {
      expect(studyShareCard(study.slug)?.title).toBe(study.title);
    }
    expect(studyShareCard("nope")).toBeUndefined();
  });

  it("REQ-SEO-02: gives every page its own route file, with its alt text there or on the study page", () => {
    const folders = entries.map(([path]) =>
      path.startsWith("/work/") ? "work/[slug]" : path.slice(1),
    );
    for (const folder of new Set(folders)) {
      const source = readFileSync(
        join(process.cwd(), "src/app", folder, "opengraph-image.tsx"),
        "utf8",
      );
      // The five studies share one file, so each page names its card's alt
      // text itself (src/lib/page-metadata.ts).
      expect(source.includes("export const alt ="), folder).toBe(
        folder !== "work/[slug]",
      );
    }
  });

  it("REQ-SEO-02: gives every folder with a page a share card of its own", () => {
    const app = join(process.cwd(), "src/app");
    const folders = readdirSync(app, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /(?:^|\/)page\.tsx$/.test(file))
      .map((file) => file.replace(/page\.tsx$/, ""));

    expect(folders).toHaveLength(7);
    for (const folder of folders) {
      expect(
        existsSync(join(app, folder, "opengraph-image.tsx")),
        folder || "/",
      ).toBe(true);
    }
  });

  it("REQ-SEO-02: gives every card its own picture from the list, no two the same", () => {
    expect(entries.map(([, card]) => card.picture)).toEqual(PICTURES);
    const pictures = PICTURES.map((file) =>
      createHash("sha256")
        .update(readFileSync(join(process.cwd(), "assets/og", file)))
        .digest("hex"),
    );
    expect(new Set(pictures).size).toBe(PICTURES.length);
  });

  it.each(entries)("REQ-SEO-02: %s has short, finished words", (path, card) => {
    expect(card.address).toBe(`t7sen.com${path === "/" ? "" : path}`);
    expect(card.label.join(" · ").length).toBeLessThanOrEqual(24);
    expect(card.title.length).toBeLessThanOrEqual(40);
    expect(card.line.length).toBeLessThanOrEqual(80);
    expect(card.line).toMatch(/\.$/);
    expect(card.alt).toContain(card.title);
    for (const text of [...card.label, card.title, card.line, card.alt]) {
      expect(text.trim()).not.toBe("");
      expect(text).not.toMatch(DASH_OR_BANG);
      expect(text).not.toMatch(MARKER);
    }
  });

  it("REQ-CNT-10: the home card claims nothing about the viewer's GPU", () => {
    expect(shareCards["/"].title).toBe(headlines.still);
  });

  it("REQ-CNT-04: SystemSeven's card says it is in progress and not running", () => {
    const card = shareCards["/work/systemseven"];
    expect(card.label).toEqual(["In progress", "Discord"]);
    expect(card.line).toContain("not running yet");
  });

  it("REQ-SEO-02: the lines written for a card keep to their page's words", () => {
    const words = (text: string) =>
      new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
    const page = {
      "/contact": `${pages.home.contact.title} ${pages.contact.intro}`,
      "/privacy": pages.privacy.intro,
    };
    for (const [path, source] of Object.entries(page)) {
      const known = words(source);
      const line = shareCards[path as keyof typeof page].line;
      for (const word of words(line)) {
        expect(known.has(word), `${path}: ${word}`).toBe(true);
      }
    }
  });

  it("REQ-SEO-02: a first sentence does not end inside an address", () => {
    expect(firstSentence("Open t7sen.com now. Then leave.")).toBe(
      "Open t7sen.com now.",
    );
    expect(firstSentence("No full stop")).toBe("No full stop");
  });
});

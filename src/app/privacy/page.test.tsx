import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { pages } from "@/content/pages";
import { privacy } from "@/content/privacy";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import PrivacyPage, { metadata } from "./page";

function page() {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<PrivacyPage />);
  return host;
}

function textOf(element: Element | null | undefined) {
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim();
}

describe("the privacy page", () => {
  it("REQ-PRIV-07 REQ-CNT-01 the static HTML holds one h1, the intro, the note and the date", () => {
    const host = page();
    const headings = host.querySelectorAll("h1");

    expect(metadata.title).toEqual({ absolute: "Privacy, t7sen.com" });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(pages.privacy.heading);
    expect(host.textContent).toContain(pages.privacy.intro);
    expect(host.textContent).toContain(privacy.note);

    const time = host.querySelector("time");
    expect(time?.getAttribute("datetime")).toBe("2026-12-24");
    expect(time?.textContent).toBe("24 December 2026");
    expect(textOf(time?.parentElement)).toBe("Last updated: 24 December 2026");
  });

  it("REQ-PRIV-07 REQ-A11Y-02 each part is a section named by its own heading, in order, ending in the common questions and the address", () => {
    const sections = [...page().querySelectorAll("section[aria-labelledby]")];

    expect(
      sections.map((section) => {
        const id = section.getAttribute("aria-labelledby");
        const heading = section.querySelector("h2");
        expect(heading?.id).toBe(id);
        return heading?.textContent;
      }),
    ).toEqual([
      privacy.analytics.title,
      privacy.analytics.off.title,
      privacy.storage.title,
      privacy.contact.title,
      privacy.host.title,
      privacy.common.title,
      privacy.questions.title,
    ]);
  });

  it("REQ-PRIV-07 three summary cards come first, then a contents list whose every link reaches a part, none marked in the static HTML", () => {
    const host = page();
    const summary = host.querySelector(
      `section[aria-label="${privacy.summary.name}"]`,
    );
    expect(summary?.querySelectorAll("li")).toHaveLength(3);
    for (const card of privacy.summary.cards) {
      expect(textOf(summary)).toContain(`${card.lead}${card.text}`.trim());
    }

    const nav = host.querySelector(
      `nav[aria-label="${privacy.contents.name}"]`,
    );
    const links = [...(nav?.querySelectorAll("a") ?? [])];
    expect(links.map((link) => link.textContent)).toEqual(
      privacy.contents.parts.map((part) => part.label),
    );
    for (const link of links) {
      const id = link.getAttribute("href")?.slice(1) ?? "";
      const part = host.querySelector(`#${id}`);
      expect(part?.tagName, id).toBe("SECTION");
      expect(part?.className, id).toContain("scroll-mt-24");
      expect(link.className).toContain("min-h-11");
    }
    // The part being read is marked once the page's script runs, never
    // before, and no part looks chosen by default [T7SEN, 19 Nov 2026].
    for (const link of links) {
      expect(link.getAttribute("aria-current")).toBeNull();
      expect(link.className).toBe(links[0]?.className);
    }
    // The summary, then the contents, then the parts.
    expect(
      summary?.compareDocumentPosition(nav as Node) ===
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(true);
  });

  it("REQ-PRIV-07 every common question is a term with its answer", () => {
    const part = page().querySelector("#common-questions");
    const rows = [...(part?.querySelectorAll("dl > div") ?? [])];
    expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual(
      privacy.common.items.map((item) => item.question),
    );
    expect(rows.map((row) => row.querySelector("dd")?.textContent)).toEqual(
      privacy.common.items.map((item) => item.answer),
    );
  });

  it("REQ-PRIV-07 every paragraph of the words is on the page, with the four ways to turn analytics off as a list", () => {
    const host = page();
    const text = host.textContent ?? "";

    for (const paragraph of [
      ...privacy.analytics.paragraphs,
      privacy.analytics.off.lead,
      ...privacy.storage.paragraphs,
      ...privacy.contact.paragraphs,
      ...privacy.host.paragraphs,
      privacy.questions.text,
    ]) {
      expect(text).toContain(paragraph);
    }
    expect(
      [...host.querySelectorAll("#turning-off ul li")].map(
        (item) => item.textContent,
      ),
    ).toEqual([...privacy.analytics.off.ways]);
    expect(host.querySelector("#turning-off h2")?.textContent).toBe(
      privacy.analytics.off.title,
    );
  });

  it("REQ-PRIV-07 every stored key is a term with how long it is kept, beside what it remembers", () => {
    const rows = [...page().querySelectorAll("#storage dl > div")];

    expect(rows).toHaveLength(privacy.storage.keys.length);
    rows.forEach((row, index) => {
      const entry = privacy.storage.keys[index];
      if (entry === undefined) throw new Error("a row with no key");
      const term = row.querySelector("dt");
      expect(textOf(term)).toBe(
        `${entry.key}${privacy.storage.kinds[entry.kind]}`,
      );
      expect(row.querySelector("dd")?.textContent).toBe(entry.remembers);
    });
  });

  it("REQ-PRIV-07 REQ-A11Y-02 the address is a mail link with a 44 px target", () => {
    const link = page().querySelector('a[href^="mailto:"]');

    expect(link?.getAttribute("href")).toBe(privacy.questions.link.href);
    expect(link?.textContent).toContain(privacy.questions.link.label);
    expect(link?.className).toContain("min-h-11");
  });

  it("REQ-MOT-05 below the first screen the summary cards, the turning-off panel and each stored key and question rise into view; with scripts off nothing is hidden", () => {
    const host = page();
    const marked = [...host.querySelectorAll("[data-reveal]")];
    const cards = [
      ...host.querySelectorAll(
        `section[aria-label="${privacy.summary.name}"] li`,
      ),
    ];
    const turningOff = host.querySelector("#turning-off > *");
    const keyRows = [...host.querySelectorAll("#storage dl > div")];
    const questionRows = [
      ...host.querySelectorAll("#common-questions dl > div"),
    ];

    expect(cards).toHaveLength(privacy.summary.cards.length);
    expect(keyRows).toHaveLength(privacy.storage.keys.length);
    expect(questionRows).toHaveLength(privacy.common.items.length);
    for (const block of [...cards, turningOff, ...keyRows, ...questionRows]) {
      expect(block?.getAttribute("data-reveal")).toBe("");
    }
    // The part titles split on their own; the marks hide nothing by
    // themselves, only the script does.
    for (const heading of host.querySelectorAll("h2")) {
      expect(heading.hasAttribute("data-reveal")).toBe(false);
    }
    expect(host.querySelector("[data-reveal-waiting]")).toBeNull();
    expect(marked.length).toBeGreaterThanOrEqual(
      cards.length + 1 + keyRows.length + questionRows.length,
    );
  });

  it("REQ-I18N-01 no physical left or right utility", () => {
    const classes = [...page().querySelectorAll("[class]")]
      .map((node) => node.getAttribute("class") ?? "")
      .join(" ");

    expect(findPhysicalClasses(classes)).toEqual([]);
  });
});

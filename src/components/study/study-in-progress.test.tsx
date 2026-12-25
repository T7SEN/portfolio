import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkSection } from "@/components/home/work-section";
import MenuDialog from "@/components/interface/menu-dialog";
import { MENU_ROWS } from "@/components/interface/menu-rows";
import { shortStudies, studies } from "@/content";
import { studyPage } from "@/content/pages";
import { studyShareCard } from "@/content/share-cards";
import { studyInProgress } from "@/content/unfinished.fixture";
import { overlayStore } from "@/lib/overlay-store";

import { StudyTable } from "./study-table";

// Everything that reads the study list, with one short study swapped for a
// made-up one in progress: such a study says so wherever it is listed, so it
// never reads as shipped (REQ-CNT-04). The list is replaced for this file
// alone, so every other test reads the real one. A real study in progress may
// stand beside it, so each check names every study it expects.
vi.mock("@/content", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/content")>();
  const { studyInProgress: made } =
    await import("@/content/unfinished.fixture");
  const swap = <T extends { slug: string }>(list: readonly T[]) =>
    list.map((study) => (study.slug === made.slug ? made : study));
  return {
    ...actual,
    studies: swap(actual.studies),
    shortStudies: swap(actual.shortStudies),
    getStudy: (slug: string) =>
      slug === made.slug ? made : actual.getStudy(slug),
  };
});

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

const unfinished = shortStudies.filter((study) => study.inProgress);

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("a study in progress in the study list", () => {
  it("REQ-CNT-04 stands in the list once, beside shipped ones", () => {
    expect(studies.filter((study) => study === studyInProgress)).toHaveLength(
      1,
    );
    expect(
      shortStudies.filter((study) => study === studyInProgress),
    ).toHaveLength(1);
    expect(unfinished).toContain(studyInProgress);
    expect(shortStudies.length).toBeGreaterThan(1);
  });

  it("REQ-CNT-04 REQ-A11Y-06 its /work row says In progress and keeps the glow; the shipped rows do not", () => {
    const host = render(<StudyTable labelledBy="page-heading" />);
    const marked = [...host.querySelectorAll('a[data-state="in-progress"]')];

    expect(
      marked.map((link) => link.closest("tr")?.getAttribute("data-study")),
    ).toEqual(unfinished.map((study) => study.slug));
    for (const link of marked) {
      expect(link.textContent).toContain(studyInProgress.listing.studyLabel);
      expect(classesOf(link)).toContain("text-glow");
      expect(classesOf(link)).not.toContain("text-text");
    }
    const shipped = [...host.querySelectorAll("tr[data-study] a")].filter(
      (link) =>
        link.closest("tr")?.getAttribute("data-study") !== studyInProgress.slug,
    );
    expect(shipped.length).toBeGreaterThan(1);
    for (const link of shipped) {
      expect(classesOf(link)).not.toContain("text-glow");
    }
  });

  it("REQ-CNT-04 its card in the home work chapter is marked, a shipped one is not", () => {
    const cards = [
      ...render(<WorkSection />).querySelectorAll("ul > li > article"),
    ];
    expect(cards).toHaveLength(shortStudies.length);
    expect(
      cards
        .filter((card) => card.textContent?.includes("In progress"))
        .map((card) => card.querySelector("h3")?.textContent),
    ).toEqual(unfinished.map((study) => study.title));
  });

  it("REQ-CNT-04 its share card is labelled In progress in place of Short study", () => {
    const card = studyShareCard(studyInProgress.slug);
    expect(card?.title).toBe(studyInProgress.title);
    expect(card?.label).toEqual([studyPage.inProgress, studyInProgress.tag]);
    expect(card?.line).toBe(studyInProgress.listing.line);
  });

  it("REQ-CNT-04 REQ-NAV-03 its menu row ends in a violet In progress, and its preview wears the badge", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: media.includes("pointer: fine"),
      media,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<MenuDialog />);
    });
    await act(async () => {
      overlayStore.open("menu");
    });

    const rows = [
      ...document.querySelectorAll<HTMLElement>('[data-part="menu-row"]'),
    ];
    const at = MENU_ROWS.findIndex((row) => row.slug === studyInProgress.slug);
    expect(MENU_ROWS.map((row) => row.inProgress)).toEqual(
      studies.map((study) => study.kind === "short" && study.inProgress),
    );
    expect(rows[at]?.textContent).toContain(studyInProgress.title);
    expect(rows[at]?.lastElementChild?.textContent).toBe("In progress");
    for (const [index, row] of rows.entries()) {
      expect(classesOf(row.lastElementChild).includes("text-violet")).toBe(
        MENU_ROWS[index]?.inProgress,
      );
    }

    await act(async () => {
      rows[at]?.focus();
    });
    const badge = [...document.querySelectorAll("aside span")].find(
      (node) =>
        node.textContent === "In progress" &&
        node.querySelector('span[aria-hidden="true"]') !== null,
    );
    expect(classesOf(badge)).toContain("text-violet");

    await act(async () => {
      overlayStore.close();
      root.unmount();
    });
    overlayStore.takeReturnFocus();
  });
});

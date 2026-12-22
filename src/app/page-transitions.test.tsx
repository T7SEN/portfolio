import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { fullStudies, studies, studyHref } from "@/content";
import type { Study } from "@/content/types";
import { MORPH_WORDS, PAGE_MOVES, studyMorph } from "@/lib/nav-direction";

import AboutPage from "./about/page";
import ContactPage from "./contact/page";
import HomePage from "./page";
import PrivacyPage from "./privacy/page";
import V1Page from "./v1/page";
import StudyPage from "./work/[slug]/page";
import WorkPage from "./work/page";

// React's ViewTransition adds nothing to the markup, so each one stands in
// here as an element that writes its props down, for the tests to read.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  type Props = {
    children?: ReactNode;
    name?: string;
    share?: unknown;
    enter?: unknown;
    exit?: unknown;
    default?: unknown;
  };
  function ViewTransition({ children, ...props }: Props) {
    return actual.createElement(
      "view-transition",
      {
        "data-name": props.name,
        "data-share": JSON.stringify(props.share),
        "data-enter": JSON.stringify(props.enter),
        "data-exit": JSON.stringify(props.exit),
        "data-default": JSON.stringify(props.default),
      },
      children,
    );
  }
  return { ...actual, ViewTransition };
});

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

async function studyPage(study: Study) {
  return render(
    await StudyPage({
      params: Promise.resolve({ slug: study.slug }),
    } as PageProps<"/work/[slug]">),
  );
}

async function everyPage() {
  return [
    ["/", render(<HomePage />)],
    ["/work", render(<WorkPage />)],
    ["/about", render(<AboutPage />)],
    ["/contact", render(<ContactPage />)],
    ["/privacy", render(<PrivacyPage />)],
    ["/v1", render(<V1Page />)],
    ...(await Promise.all(
      studies.map(
        async (study) =>
          [studyHref(study.slug), await studyPage(study)] as const,
      ),
    )),
  ] as const;
}

function namesOn(page: Element) {
  return [...page.querySelectorAll("view-transition[data-name]")].map(
    (mark) => mark.getAttribute("data-name") ?? "",
  );
}

describe("page transitions", () => {
  it("REQ-MOT-01 every page's content sits in one ViewTransition that slides by the move's type, crossfades with none and animates nothing else", async () => {
    for (const [path, page] of await everyPage()) {
      const outer = page.firstElementChild;
      expect(outer?.tagName.toLowerCase(), path).toBe("view-transition");
      expect(page.children, path).toHaveLength(1);
      expect(outer?.hasAttribute("data-name"), path).toBe(false);
      expect(JSON.parse(outer?.getAttribute("data-enter") ?? ""), path).toEqual(
        PAGE_MOVES,
      );
      expect(JSON.parse(outer?.getAttribute("data-exit") ?? ""), path).toEqual(
        PAGE_MOVES,
      );
      expect(outer?.getAttribute("data-default"), path).toBe('"none"');
      // The only page-level one: the rest are named morph pairs.
      const unnamed = page.querySelectorAll("view-transition:not([data-name])");
      expect(unnamed, path).toHaveLength(1);
    }
  });

  it("REQ-MOT-01 the home page's chapters stay main's own children: no wrapper element between them and the page", () => {
    const outer = render(<HomePage />).firstElementChild;
    expect(
      [
        ...(outer?.querySelectorAll(":scope > section[data-chapter]") ?? []),
      ].map((chapter) => chapter.getAttribute("data-chapter")),
    ).toEqual(["hero", "bloom", "work", "making-of", "about", "contact"]);
  });

  it("REQ-MOT-02 no page holds two equal transition names", async () => {
    for (const [path, page] of await everyPage()) {
      const names = namesOn(page);
      expect(new Set(names).size, path).toBe(names.length);
    }
  });

  it("REQ-MOT-02 the home rows pair each full study's title and frame with its page, /work pairs each study's title, and nothing else pairs", async () => {
    const home = namesOn(render(<HomePage />));
    const work = namesOn(render(<WorkPage />));

    expect(home).toEqual(
      fullStudies.flatMap((study) => [
        studyMorph(study.slug, "picture").name,
        studyMorph(study.slug, "title").name,
      ]),
    );
    expect(work).toEqual(
      studies.map((study) => studyMorph(study.slug, "title").name),
    );

    for (const study of studies) {
      const page = namesOn(await studyPage(study));
      expect(page).toEqual(
        study.kind === "full"
          ? [
              studyMorph(study.slug, "title").name,
              studyMorph(study.slug, "picture").name,
            ]
          : [studyMorph(study.slug, "title").name],
      );
      // Each name on a study page belongs to that study alone.
      for (const name of page) expect(name.endsWith(study.slug)).toBe(true);
    }
  });

  it("REQ-MOT-02 each pair is shared only for its study's open and close types, and animates nothing on its own", async () => {
    const pages = [render(<HomePage />), render(<WorkPage />)];
    for (const study of studies) pages.push(await studyPage(study));

    for (const page of pages) {
      for (const mark of page.querySelectorAll("view-transition[data-name]")) {
        const name = mark.getAttribute("data-name") ?? "";
        const slug = studies.find((study) => name.endsWith(study.slug))?.slug;
        const part = name.startsWith("study-picture-") ? "picture" : "title";
        expect(slug, name).toBeDefined();
        if (slug === undefined) continue;
        expect(JSON.parse(mark.getAttribute("data-share") ?? "")).toEqual(
          studyMorph(slug, part).share,
        );
        expect(mark.getAttribute("data-default")).toBe('"none"');
      }
    }
  });

  it("REQ-MOT-02 a morphing title wraps its words in a box that fits them, and the words read as before", async () => {
    const pages = [render(<HomePage />), render(<WorkPage />)];
    for (const study of studies) pages.push(await studyPage(study));

    for (const page of pages) {
      for (const mark of page.querySelectorAll(
        'view-transition[data-name^="study-title-"]',
      )) {
        const words = mark.firstElementChild;
        expect(words?.tagName.toLowerCase()).toBe("span");
        expect(words?.getAttribute("class")).toBe(MORPH_WORDS);
        expect(mark.parentElement?.textContent).toBe(words?.textContent);
      }
    }
  });

  it("REQ-MOT-02 a study page marks the box its title's words take and, on a full study, its picture's box, for the field's re-form", async () => {
    for (const study of studies) {
      const page = await studyPage(study);
      const title = page.querySelectorAll("[data-carry-title]");
      expect(title).toHaveLength(1);
      expect(title[0]?.closest("h1")?.id).toBe("study-title");
      expect(title[0]?.textContent).toBe(study.title);

      const picture = page.querySelectorAll("[data-carry-picture]");
      if (study.kind === "full" && typeof study.screenshot !== "string") {
        expect(picture).toHaveLength(1);
        expect(picture[0]?.querySelector("img")).not.toBeNull();
        // The caption stays outside the box that morphs.
        expect(picture[0]?.querySelector("figcaption")).toBeNull();
        expect(picture[0]?.parentElement?.getAttribute("data-name")).toBe(
          studyMorph(study.slug, "picture").name,
        );
      } else {
        expect(picture).toHaveLength(0);
      }
    }
  });
});

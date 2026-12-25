import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { pages } from "@/content/pages";
import { seo } from "@/content/seo";
import { v1 } from "@/content/v1";
import { pageTitle } from "@/lib/page-metadata";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import V1Page, { metadata } from "./page";

const { compare, gallery } = v1;

function page() {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<V1Page />);
  return host;
}

describe("the v1 archive page", () => {
  it("REQ-SEO-01 its title, description and address come from the shared helper", () => {
    expect(metadata.title).toEqual({ absolute: pageTitle(seo["/v1"].title) });
    expect(metadata.description).toBe(seo["/v1"].description);
    expect(metadata.alternates?.canonical).toBe("/v1");
  });

  it("REQ-CNT-01 REQ-CNT-09 the static HTML holds one h1, the intro and every word of the archive", () => {
    const host = page();
    const headings = host.querySelectorAll("h1");
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(pages.v1.title);

    const text = host.textContent ?? "";
    for (const words of [
      pages.v1.intro,
      ...[compare.before, compare.after].flatMap((side) => [
        side.title,
        ...side.label,
        ...side.facts,
      ]),
      gallery.views.desktop,
      gallery.views.phone,
      compare.figure.note,
      ...gallery.notes,
      ...gallery.shots.flatMap((shot) => [
        shot.title,
        shot.caption,
        shot.leftOut,
      ]),
    ]) {
      expect(text).toContain(words);
    }
    expect(text).not.toMatch(/\[(?:FILL|CONFIRM)/);
  });

  it("REQ-CNT-09 REQ-A11Y-02 REQ-MOT-08 the before and after comes first, then the gallery, each a section named and marked by its heading", () => {
    const sections = [...page().querySelectorAll("section")];
    expect(
      sections.map((section) => {
        const heading = section.querySelector("h2");
        expect(section.getAttribute("aria-labelledby")).toBe(heading?.id);
        expect(section.getAttribute("data-rail-part")).toBe(
          heading?.textContent,
        );
        return [section.id, heading?.textContent];
      }),
    ).toEqual([
      ["before-and-after", compare.title],
      ["gallery", gallery.title],
    ]);
  });

  it("REQ-CNT-09 each side shows its own figure under the same name", () => {
    const sides = [...page().querySelectorAll("#before-and-after li dl")];
    expect(sides.map((side) => side.querySelector("dd")?.textContent)).toEqual([
      `${compare.before.kilobytes} KB`,
      `${compare.after.kilobytes} KB`,
    ]);
    for (const side of sides) {
      expect(side.querySelector("dt")?.textContent).toBe(compare.figure.label);
    }
  });

  it("REQ-CNT-09 REQ-PERF-03 each page is a figure with both its views, sized and lazy, and a caption", () => {
    const figures = [...page().querySelectorAll("#gallery figure")];
    expect(figures).toHaveLength(gallery.shots.length);
    figures.forEach((figure, index) => {
      const shot = gallery.shots[index];
      if (shot === undefined) throw new Error("a figure with no shot");
      const images = [...figure.querySelectorAll("img")];
      expect(images.map((image) => image.getAttribute("src"))).toEqual([
        shot.desktop.src,
        shot.phone.src,
      ]);
      images.forEach((image, at) => {
        const view = at === 0 ? shot.desktop : shot.phone;
        expect(image.getAttribute("alt")).toBe(view.alt);
        expect(image.getAttribute("width")).toBe(String(view.width));
        expect(image.getAttribute("height")).toBe(String(view.height));
        expect(image.getAttribute("loading")).toBe("lazy");
      });
      expect(figure.querySelector("figcaption")?.textContent).toBe(
        `${shot.caption}${shot.leftOut}`,
      );
    });
  });

  it("REQ-A11Y-01 with large text a phone picture is never wider than its column, and a long word in a side may break", () => {
    const host = page();
    for (const view of host.querySelectorAll("#gallery figure .w-52")) {
      expect(view.classList.contains("max-w-full")).toBe(true);
      expect(view.parentElement?.className).toMatch(
        /(?:^| )grid-cols-\[minmax\(0,1fr\)\]/,
      );
    }
    expect(host.querySelectorAll("#gallery figure .w-52")).toHaveLength(
      gallery.shots.length,
    );
    const sides = [...host.querySelectorAll("#before-and-after li")];
    expect(sides.length).toBeGreaterThan(0);
    for (const side of host.querySelectorAll("#before-and-after li ul")) {
      expect(side.parentElement?.className).toMatch(/wrap-anywhere/);
    }
  });

  it("REQ-MOT-05 each side and each figure rises into view, and with scripts off nothing is hidden", () => {
    const host = page();
    expect(host.querySelectorAll("li[data-reveal]")).toHaveLength(
      2 + gallery.shots.length,
    );
    expect(host.querySelector("[data-reveal-waiting]")).toBeNull();
  });

  it("REQ-CNT-09 the page links nowhere, since v1's code is private", () => {
    expect(page().querySelectorAll("a")).toHaveLength(0);
  });

  it("REQ-I18N-01 no physical left or right utility", () => {
    const classes = [...page().querySelectorAll("[class]")]
      .map((node) => node.getAttribute("class") ?? "")
      .join(" ");
    expect(findPhysicalClasses(classes)).toEqual([]);
  });
});

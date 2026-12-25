import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import AboutPage from "@/app/about/page";
import { AboutSection } from "@/components/home/about-section";
import { about } from "@/content/about";
import { isMarker } from "@/content/markers";
import { waitingLink } from "@/content/unfinished.fixture";
import { personData } from "@/lib/structured-data";

// Both places that list T7SEN's links, and the structured data, with one
// made-up link whose address is not supplied yet (REQ-CNT-05). The copy is
// replaced for this file alone, so every other test reads the real one.
vi.mock("@/content/about", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/content/about")>();
  const { waitingLink: waiting } = await import("@/content/unfinished.fixture");
  return {
    ...actual,
    about: {
      ...actual.about,
      links: [...actual.about.links, waiting],
      elsewhere: [...actual.about.elsewhere, waiting],
    },
  };
});

function render(element: React.ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

describe("an address not supplied yet", () => {
  it.each([
    ["the home About chapter", <AboutSection key="home" />, about.links],
    ["/about's Elsewhere", <AboutPage key="page" />, about.elsewhere],
  ] as const)(
    "REQ-CNT-05 %s shows it as its label and marker, never as a link, and links the rest",
    (_where, element, links) => {
      const host = render(element);
      const hrefs = [...host.querySelectorAll("a")].map((link) =>
        link.getAttribute("href"),
      );

      expect(isMarker(waitingLink.href)).toBe(true);
      expect(host.textContent).toContain(
        `${waitingLink.label} ${waitingLink.href}`,
      );
      expect(hrefs).not.toContain(waitingLink.href);
      const real = links.filter((link) => !isMarker(link.href));
      expect(real.length).toBeGreaterThan(0);
      for (const link of real) expect(hrefs).toContain(link.href);
    },
  );

  it("REQ-CNT-05 REQ-SEO-04 the structured data leaves it out", () => {
    const { sameAs } = personData();
    expect(sameAs.length).toBeGreaterThan(0);
    expect(sameAs).not.toContain(waitingLink.href);
  });
});

import { describe, expect, it } from "vitest";

import { pageAddress, pageMetadata, pageTitle } from "./page-metadata";

describe("a page's metadata", () => {
  it("REQ-SEO-01 names the page first and the site second", () => {
    expect(pageTitle("Work")).toBe("Work, t7sen.com");
    expect(
      pageMetadata({ path: "/work", title: "Work", description: "Words." })
        .title,
    ).toEqual({ absolute: "Work, t7sen.com" });
  });

  it("REQ-SEO-01 keeps a whole title as it is", () => {
    const { title, openGraph, twitter } = pageMetadata({
      path: "/",
      title: { whole: "T7SEN, Software Architect" },
      description: "Words.",
    });
    expect(title).toEqual({ absolute: "T7SEN, Software Architect" });
    expect(openGraph?.title).toBe("T7SEN, Software Architect");
    expect(twitter?.title).toBe("T7SEN, Software Architect");
  });

  it("REQ-SEO-01 gives the canonical link, Open Graph and Twitter fields one title, one description and one address, and names no picture", () => {
    const metadata = pageMetadata({
      path: "/about",
      title: "About",
      description: "Words.",
    });
    expect(metadata.description).toBe("Words.");
    expect(metadata.alternates).toEqual({ canonical: "/about" });
    expect(metadata.openGraph).toEqual({
      type: "website",
      siteName: "T7SEN",
      locale: "en_GB",
      url: "/about",
      title: "About, t7sen.com",
      description: "Words.",
    });
    expect(metadata.twitter).toEqual({
      card: "summary_large_image",
      title: "About, t7sen.com",
      description: "Words.",
    });
  });

  it("REQ-SEO-02 a page that gives its card's alt text names the card with it", () => {
    const { openGraph } = pageMetadata({
      path: "/work/coup-online",
      title: "Coup Online study",
      description: "Words.",
      cardAlt: "The card.",
    });
    expect(openGraph?.images).toEqual([
      {
        url: "/work/coup-online/opengraph-image",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "The card.",
      },
    ]);
  });

  it("REQ-SEO-03 an address is the site's own, the home page's with no slash at its end", () => {
    expect(pageAddress("/")).toBe("https://t7sen.com");
    expect(pageAddress("/work")).toBe("https://t7sen.com/work");
  });
});

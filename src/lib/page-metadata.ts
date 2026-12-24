import type { Metadata } from "next";

import type { Seo } from "@/content/seo";
import { site } from "@/content/site";
import type { Text } from "@/content/types";

/** The site's public address: every canonical link and card address starts here. */
export const SITE_URL = "https://t7sen.com";
export const SITE_HOST = "t7sen.com";

/** Every share card's size and type (src/lib/share-card.tsx). */
export const CARD_SIZE = { width: 1200, height: 630 } as const;
export const CARD_TYPE = "image/png";

export type PageAddress = "/" | `/${string}`;

export type PageMeta = Seo & {
  path: PageAddress;
  /**
   * What the page's share card shows, for a route whose image file serves
   * several pages and so can export only one text.
   */
  cardAlt?: Text;
};

/**
 * A page's full address. The home page's has no slash at its end, the form
 * Next.js gives its canonical link, so the sitemap names the same address.
 */
export function pageAddress(path: PageAddress): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

/** A page's title in the one form every page uses (REQ-SEO-01). */
export function pageTitle(name: string): string {
  return `${name}, ${SITE_HOST}`;
}

/**
 * A page's title, description, canonical address, Open Graph and Twitter
 * fields (REQ-SEO-01). A page's openGraph replaces its parent's whole, so
 * every page builds all of it here. Each route's opengraph-image file adds
 * its own picture and alt text (REQ-SEO-02); a page that gives cardAlt names
 * that same picture here instead, since naming one switches the file's off.
 */
export function pageMetadata({
  path,
  title,
  description,
  cardAlt,
}: PageMeta): Metadata {
  const whole = typeof title === "string" ? pageTitle(title) : title.whole;
  return {
    title: { absolute: whole },
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: site.name,
      // The format wants a language and a territory; the words are British.
      locale: "en_GB",
      url: path,
      title: whole,
      description,
      ...(cardAlt && {
        images: [
          {
            url: `${path}/opengraph-image`,
            ...CARD_SIZE,
            type: CARD_TYPE,
            alt: cardAlt,
          },
        ],
      }),
    },
    twitter: { card: "summary_large_image", title: whole, description },
  };
}

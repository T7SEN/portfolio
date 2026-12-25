import { createHash } from "node:crypto";

import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import { studies, studyHref } from "../src/content";
import { SITE_URL } from "../src/lib/page-metadata";
import { quietServices } from "./support/quiet";
import { ROUTES } from "./support/routes";

const CARD = { width: 1200, height: 630 };
const PNG_SIGNATURE = "89504e470d0a1a0a";
const MARKER = /\[(?:FILL|CONFIRM)/;

test.beforeEach(async ({ context }) => {
  await quietServices(context);
});

type Head = {
  title: string;
  canonical: string[];
  /** Every meta element's name or property, with its content. */
  meta: [name: string, content: string][];
  jsonLd: string[];
};

// The served HTML, read as a crawler reads it: fetched once and parsed on an
// empty page, so no script of the site runs and nothing waits on the field.
async function headOf(
  page: Page,
  request: APIRequestContext,
  path: string,
  status = 200,
): Promise<Head> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(status);
  return page.evaluate(
    (html) => {
      const parsed = new DOMParser().parseFromString(html, "text/html");
      const all = (selector: string) => [...parsed.querySelectorAll(selector)];
      return {
        title: all("title")
          .map((title) => title.textContent)
          .join("|"),
        canonical: all('link[rel="canonical"]').map(
          (link) => link.getAttribute("href") ?? "",
        ),
        meta: all("meta[name], meta[property]").map(
          (meta): [string, string] => [
            meta.getAttribute("name") ?? meta.getAttribute("property") ?? "",
            meta.getAttribute("content") ?? "",
          ],
        ),
        jsonLd: all('script[type="application/ld+json"]').map(
          (script) => script.textContent ?? "",
        ),
      };
    },
    await response.text(),
  );
}

function valuesOf(head: Head, name: string): string[] {
  return head.meta.filter(([key]) => key === name).map(([, value]) => value);
}

/** The one value of a meta name; none, or two, fails the test. */
function valueOf(head: Head, name: string): string {
  const values = valuesOf(head, name);
  expect(values, name).toHaveLength(1);
  return values[0] ?? "";
}

// The live site may not hold this build yet, so a card is asked for by its
// path, from the server under test.
async function cardAt(request: APIRequestContext, path: string) {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  expect(response.headers()["content-type"], path).toContain("image/png");
  return response.body();
}

// The home page's address has no slash at its end, in the canonical link,
// og:url and the sitemap alike.
function addressOf(path: string): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

for (const route of ROUTES) {
  test(`REQ-SEO-01 ${route.path} has one title, description and canonical address, repeated in its Open Graph and Twitter fields`, async ({
    page,
    request,
  }) => {
    const head = await headOf(page, request, route.path);
    const description = valueOf(head, "description");

    expect(head.title).toMatch(
      route.path === "/" ? /^T7SEN, Software Architect$/ : /^.+, t7sen\.com$/,
    );
    expect(description.length).toBeGreaterThanOrEqual(45);
    expect(description.length).toBeLessThanOrEqual(160);
    expect(head.canonical).toEqual([addressOf(route.path)]);
    expect(valueOf(head, "og:title")).toBe(head.title);
    expect(valueOf(head, "og:description")).toBe(description);
    expect(valueOf(head, "og:url")).toBe(addressOf(route.path));
    expect(valueOf(head, "og:site_name")).toBe("T7SEN");
    expect(valueOf(head, "og:locale")).toBe("en_GB");
    expect(valueOf(head, "twitter:card")).toBe("summary_large_image");
    expect(valueOf(head, "twitter:title")).toBe(head.title);
    expect(valueOf(head, "twitter:description")).toBe(description);
    for (const [name, content] of head.meta) {
      expect(content, name).not.toMatch(MARKER);
    }
  });

  test(`REQ-SEO-02 ${route.path} names one share card of its own, a PNG of 1200 by 630 with a text alternative`, async ({
    page,
    request,
  }) => {
    const head = await headOf(page, request, route.path);
    const address = valueOf(head, "og:image");
    const { origin, pathname, search } = new URL(address);

    expect(origin).toBe(SITE_URL);
    expect(pathname).toMatch(
      new RegExp(
        `^${route.path === "/" ? "" : route.path}/opengraph-image(?:[-/][^/]+)?$`,
      ),
    );
    expect(valueOf(head, "og:image:type")).toBe("image/png");
    expect(valueOf(head, "og:image:width")).toBe(String(CARD.width));
    expect(valueOf(head, "og:image:height")).toBe(String(CARD.height));
    expect(valueOf(head, "og:image:alt").trim()).not.toBe("");
    expect(valueOf(head, "twitter:image")).toBe(address);

    const card = await cardAt(request, `${pathname}${search}`);
    expect(card.subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
    // The first chunk of a PNG holds its size.
    expect({
      width: card.readUInt32BE(16),
      height: card.readUInt32BE(20),
    }).toEqual(CARD);
  });

  test(`REQ-SEO-04 REQ-SEO-05 ${route.path} describes T7SEN, and a study page its study, in structured data with no marker, picture or date`, async ({
    page,
    request,
  }) => {
    const head = await headOf(page, request, route.path);
    for (const text of head.jsonLd) expect(text).not.toMatch(MARKER);
    const [person, work, ...others] = head.jsonLd.map(
      (text) => JSON.parse(text) as Record<string, unknown>,
    );
    expect(others).toEqual([]);

    expect(person).toEqual({
      "@context": "https://schema.org",
      "@type": "Person",
      "@id": `${SITE_URL}/#person`,
      name: "T7SEN",
      url: SITE_URL,
      jobTitle: "Software Architect",
      sameAs: expect.any(Array),
    });
    const links = person?.sameAs as string[];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(new URL(link).protocol).toBe("https:");

    const study = studies.find(({ slug }) => studyHref(slug) === route.path);
    if (study === undefined) {
      expect(work).toBeUndefined();
      return;
    }
    expect(work).toEqual({
      "@context": "https://schema.org",
      "@type": "CreativeWork",
      name: study.title,
      description: valueOf(head, "description"),
      url: addressOf(route.path),
      author: {
        "@type": "Person",
        "@id": `${SITE_URL}/#person`,
        name: "T7SEN",
      },
    });
  });
}

test("REQ-SEO-01 REQ-SEO-02 no two pages share a title, a description or a card", async ({
  page,
  request,
}) => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const cards = new Set<string>();
  for (const { path } of ROUTES) {
    const head = await headOf(page, request, path);
    titles.add(head.title);
    descriptions.add(valueOf(head, "description"));
    const { pathname, search } = new URL(valueOf(head, "og:image"));
    const card = await cardAt(request, `${pathname}${search}`);
    cards.add(createHash("sha256").update(card).digest("hex"));
  }
  expect(titles.size).toBe(ROUTES.length);
  expect(descriptions.size).toBe(ROUTES.length);
  expect(cards.size).toBe(ROUTES.length);
});

test("REQ-SEO-05 the home-screen icon is one opaque PNG of 180 by 180", async ({
  page,
  request,
}) => {
  await page.goto("/about");
  const icon = page.locator('link[rel="apple-touch-icon"]');
  await expect(icon).toHaveCount(1);
  await expect(icon).toHaveAttribute("sizes", "180x180");
  const png = await cardAt(request, (await icon.getAttribute("href")) ?? "");
  expect({
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    // Colour type 2 is red, green and blue with no transparency, which iOS
    // would fill with a colour of its own.
    colourType: png.readUInt8(25),
  }).toEqual({ width: 180, height: 180, colourType: 2 });
});

test("REQ-SEO-01 an unknown address names itself as not found, stays out of search results and claims no canonical address", async ({
  page,
  request,
}) => {
  const head = await headOf(page, request, "/no-such-page", 404);
  expect(head.title).toBe("Page not found, t7sen.com");
  expect(valuesOf(head, "robots")).toContain("noindex");
  expect(head.canonical).toEqual([]);
});

test("REQ-SEO-03 the sitemap lists every page by its canonical address and nothing else", async ({
  request,
}) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("xml");
  const xml = await response.text();
  const listed = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(
    ([, address]) => address,
  );
  expect(listed.sort()).toEqual(
    ROUTES.map(({ path }) => addressOf(path)).sort(),
  );
  expect(xml).not.toMatch(/<(?:lastmod|changefreq|priority)>/);
});

test("REQ-SEO-03 robots.txt allows every page and names the sitemap", async ({
  request,
}) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect((await response.text()).trim().split(/\s*\n\s*/)).toEqual([
    "User-Agent: *",
    "Allow: /",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
  ]);
});

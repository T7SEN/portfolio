import { expect, test, type Locator, type Page } from "@playwright/test";

import { fullStudies, shortStudies, studyHref } from "../src/content";
import { heroCopy, STATIC_TIER } from "../src/content/hero";
import { cardSettled, interceptAnalytics } from "./support/analytics";
import { FORM, stubTurnstile } from "./support/contact";
import { withoutLoader } from "./support/loader";
import { ROUTES } from "./support/routes";
import { ENGINE_TIMEOUT_MS, waitForFieldShown } from "./support/tiers";

// Every tab opens the home page with no loader cover: withoutLoader
// serves each page with its inline script emptied, as a blocked script
// leaves it. e2e/loader.spec.ts covers the cover (REQ-LOAD-01). From P6 no
// tab sends anything to the analytics service, the security check's script
// is a stand-in, and each tab is a first visit, so the analytics card shows.
test.beforeEach(async ({ context }) => {
  await withoutLoader(context);
  await interceptAnalytics(context, { mode: "quiet" });
  await stubTurnstile(context);
});

const HERO = heroCopy(STATIC_TIER);

// The two-column layouts sit side by side from this width (Tailwind's lg).
const TWO_COLUMNS_FROM_PX = 1024;
// The analytics card sits at the inline end from this width (Tailwind's sm).
const CARD_AT_END_FROM_PX = 640;

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} has no layout box`);
  return box;
}

/**
 * Two parts of one row: `start` sits at the inline start, `end` after it.
 * `wide` marks a pair that is side by side only from TWO_COLUMNS_FROM_PX;
 * below that its parts stack, which has no side to mirror.
 */
type Pair = {
  name: string;
  start: (page: Page) => Locator;
  end: (page: Page) => Locator;
  wide: boolean;
};

// The message form, the same on the home page and on /contact: its two short
// fields side by side, and Send at the end of the security check's row.
const FORM_PAIRS: readonly Pair[] = [
  {
    name: "the form's name and email fields",
    start: (page) => page.locator(`${FORM} [name="name"]`),
    end: (page) => page.locator(`${FORM} [name="email"]`),
    wide: true,
  },
  {
    name: "the form's security check and Send",
    start: (page) => page.locator(`${FORM} [data-turnstile]`),
    end: (page) => page.locator(`${FORM} button[type="submit"]`),
    wide: true,
  },
];

const PAIRS: Record<string, readonly Pair[]> = {
  "/": [
    {
      name: "the hero's headline and the dot's place",
      start: (page) => page.locator("#hero-headline"),
      end: (page) => page.locator('[data-stage="dot"]'),
      wide: true,
    },
    {
      name: "a study row's frame and its details",
      start: (page) =>
        page.locator('main [data-work-step="0"] [data-stage="frame"]'),
      end: (page) => page.locator('main [data-work-step="0"] h3'),
      wide: true,
    },
    {
      name: "the about chapter's words and its skills",
      start: (page) => page.locator("#about-heading"),
      end: (page) => page.locator('main section[data-chapter="about"] dl'),
      wide: true,
    },
    {
      name: "the contact chapter's services and its panel",
      start: (page) =>
        page.locator('main section[data-chapter="contact"] ul').first(),
      end: (page) => page.locator('[data-stage="contact"]'),
      wide: true,
    },
    ...FORM_PAIRS,
  ],
  "/work": [
    {
      name: "a table row's number and its project",
      start: (page) =>
        page.locator('main tr[data-study="making-of"] > td').first(),
      end: (page) => page.locator('main tr[data-study="making-of"] > th'),
      wide: false,
    },
  ],
  "/about": [
    {
      name: "the mark panel and the words",
      start: (page) => page.locator('[data-testid="mark-panel"]'),
      end: (page) => page.locator("#page-heading"),
      wide: true,
    },
    {
      name: "Tools I use and Elsewhere",
      start: (page) => page.locator("#skills-heading"),
      end: (page) => page.locator("#elsewhere-heading"),
      wide: true,
    },
  ],
  "/contact": [
    {
      name: "the words and the form's place",
      start: (page) => page.locator("#page-heading"),
      end: (page) => page.locator("main [data-contact-form]"),
      wide: true,
    },
    ...FORM_PAIRS,
  ],
  "/privacy": [
    {
      name: "the contents and the first part",
      start: (page) => page.locator('main nav a[href="#analytics"]'),
      end: (page) => page.locator("main section#analytics"),
      wide: true,
    },
  ],
  "/v1": [
    {
      name: "v1 and this site",
      start: (page) => page.locator("main #before-and-after li dl").first(),
      end: (page) => page.locator("main #before-and-after li dl").last(),
      wide: true,
    },
  ],
  ...Object.fromEntries(
    fullStudies.map((study) => [
      studyHref(study.slug),
      [
        {
          name: "the list of parts and the first of them",
          start: (page) => page.locator('main nav a[href="#problem"]'),
          end: (page) => page.locator("main section#problem"),
          wide: true,
        },
      ] satisfies Pair[],
    ]),
  ),
  ...Object.fromEntries(
    shortStudies.map((study) => [
      studyHref(study.slug),
      [
        {
          name: "what it is and why it exists",
          start: (page) => page.locator("main section#what"),
          end: (page) => page.locator("main section#why"),
          wide: true,
        },
      ] satisfies Pair[],
    ]),
  ),
};

type Side = { start: number; startEnd: number; end: number; endEnd: number };

/** Where each pair's two parts sit across the page, in CSS px from the left. */
async function sidesOf(page: Page, pairs: readonly Pair[]) {
  const sides: Side[] = [];
  for (const pair of pairs) {
    const start = await boxOf(pair.start(page));
    const end = await boxOf(pair.end(page));
    sides.push({
      start: start.x,
      startEnd: start.x + start.width,
      end: end.x,
      endEnd: end.x + end.width,
    });
  }
  return sides;
}

// R1 ships English only; forcing dir="rtl" shows whether the logical
// utilities hold before Arabic arrives in R2.
for (const route of ROUTES) {
  // On a phone most pairs stack, so there the test holds the layout, the
  // logo's side and any pair that stays side by side.
  test(`REQ-I18N-02 ${route.path} holds its layout with dir=rtl forced, and each pair of parts that stands side by side is mirrored`, async ({
    page,
  }, testInfo) => {
    // Above the wait for the field, so a slow field fails on that bound.
    if (route.hasField) test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
    await page.goto(route.path);
    await page.evaluate(() => document.fonts.ready);

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("the project sets no viewport");
    const pairs = (PAIRS[route.path] ?? []).filter(
      (pair) => !pair.wide || viewport.width >= TWO_COLUMNS_FROM_PX,
    );
    // Every route has a pair to check on a wide screen, a new one included.
    if (viewport.width >= TWO_COLUMNS_FROM_PX) {
      expect(pairs.length, `${route.path} has no pair`).toBeGreaterThan(0);
    }
    const ltr = await sidesOf(page, pairs);
    // The analytics card of a first visit, fixed at the inline end from
    // 640 px (below that it spans the screen, with no side to mirror). On
    // the home page it gives way to the hero at the top and is unseen.
    const card = await cardSettled(page);
    const cardHasSide =
      viewport.width >= CARD_AT_END_FROM_PX && (await card.isVisible());
    const cardLtr = cardHasSide ? await boxOf(card) : null;

    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // The screenshot is of the page with its field in place.
    if (route.hasField) await waitForFieldShown(page);

    const { overflow, width } = await page.evaluate(() => ({
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      width: document.documentElement.clientWidth,
    }));
    await page.screenshot({
      path: testInfo.outputPath(`rtl-${route.name}.png`),
      fullPage: true,
    });
    expect(overflow).toBe(0);

    // Inline start is the right side in a right-to-left page.
    const logo = await boxOf(
      page.getByRole("link", { name: "T7SEN, home", exact: true }),
    );
    expect(logo.x + logo.width / 2).toBeGreaterThan(width / 2);

    // Each pair's start part sits left of its end part from left to right,
    // and right of it from right to left (REQ-I18N-01).
    const rtl = await sidesOf(page, pairs);
    for (const [index, pair] of pairs.entries()) {
      const before = ltr[index];
      const after = rtl[index];
      if (before === undefined || after === undefined) continue;
      const line =
        `${route.path} ${pair.name}: left to right start ${Math.round(before.start)} to ${Math.round(before.startEnd)}, ` +
        `end ${Math.round(before.end)} to ${Math.round(before.endEnd)}; right to left start ` +
        `${Math.round(after.start)} to ${Math.round(after.startEnd)}, end ${Math.round(after.end)} to ${Math.round(after.endEnd)}`;
      testInfo.annotations.push({ type: "mirror", description: line });
      expect(before.startEnd, line).toBeLessThanOrEqual(before.end + 1);
      expect(after.endEnd, line).toBeLessThanOrEqual(after.start + 1);
    }

    if (cardLtr !== null) {
      const cardRtl = await boxOf(card);
      const line = `${route.path} the analytics card: left to right ${Math.round(cardLtr.x)} to ${Math.round(cardLtr.x + cardLtr.width)}, right to left ${Math.round(cardRtl.x)} to ${Math.round(cardRtl.x + cardRtl.width)} of ${width}`;
      testInfo.annotations.push({ type: "mirror", description: line });
      expect(cardLtr.x + cardLtr.width / 2, line).toBeGreaterThan(width / 2);
      expect(cardRtl.x + cardRtl.width / 2, line).toBeLessThan(width / 2);
      // The same distance from its edge of the screen either way.
      expect(
        Math.abs(cardRtl.x - (width - cardLtr.x - cardLtr.width)),
        line,
      ).toBeLessThanOrEqual(1);
    }

    if (route.path === "/") {
      // Found by its chapter: the headline's text depends on the tier.
      const hero = page.locator('section[data-chapter="hero"]');
      for (const name of [HERO.primaryAction, HERO.secondaryAction]) {
        const action = await boxOf(
          hero.getByRole("link", { name, exact: true }),
        );
        expect(action.x, name).toBeGreaterThanOrEqual(0);
        expect(action.x + action.width, name).toBeLessThanOrEqual(width);
      }
    }
  });
}

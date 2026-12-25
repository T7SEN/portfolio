import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { analyticsConfig } from "@/lib/analytics/load-analytics";

import { consentCopy } from "./consent";
import { pages } from "./pages";
import { privacy } from "./privacy";
import { site } from "./site";

// An en dash, an em dash, an exclamation mark or a spaced hyphen.
const DASH_OR_BANG = /[\u2013\u2014!]|\x20-\x20/;

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(strings);
  }
  return [];
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

// Every key the site's own code names, read from the source, so a key added
// without a line on the privacy page fails here. privacy.ts lists the keys
// and is left out.
function keysInSource(): string[] {
  const found = new Set<string>();
  for (const file of sourceFiles(join(process.cwd(), "src"))) {
    if (file.endsWith(join("content", "privacy.ts"))) continue;
    for (const match of readFileSync(file, "utf8").matchAll(
      /["'`](portfolio:[a-z0-9-]+)["'`]/g,
    )) {
      if (match[1] !== undefined) found.add(match[1]);
    }
  }
  return [...found];
}

// The consent store's two keys, named here too so the page holds them
// whether or not the scan finds the store's file.
const ANALYTICS_KEYS = ["portfolio:analytics", "portfolio:analytics-card"];

const everyText = strings(privacy).join(" ");

describe("privacy page words", () => {
  it("REQ-PRIV-07 the privacy page names PostHog, replays, the stored keys, Turnstile, Resend and the host's logs", () => {
    const analytics = strings(privacy.analytics).join(" ");
    expect(analytics).toContain("PostHog");
    expect(analytics).toMatch(/EU/);
    expect(analytics).toMatch(/session replays/);
    expect(analytics).toMatch(/starts on your first visit/);
    expect(analytics).toMatch(/typed into a field is hidden/);

    const stored: readonly string[] = privacy.storage.keys.map(
      ({ key }) => key,
    );
    for (const key of ANALYTICS_KEYS) expect(stored).toContain(key);

    const contact = privacy.contact.paragraphs.join(" ");
    expect(contact).toContain("Cloudflare Turnstile");
    expect(contact).toContain("Resend");
    expect(contact).toMatch(/Nothing is stored on the site/);
    expect(contact).toContain("I only use your details to reply.");

    const host = privacy.host.paragraphs.join(" ");
    expect(host).toContain("Vercel");
    expect(host).toMatch(/logs/);
  });

  it("REQ-PRIV-07 every storage key the site's code names has a line, and the page lists no key the code does not have", () => {
    const stored: readonly string[] = privacy.storage.keys.map(
      ({ key }) => key,
    );
    expect(new Set(stored).size).toBe(stored.length);
    expect([...stored].sort()).toEqual(
      [...new Set([...keysInSource(), ...ANALYTICS_KEYS])].sort(),
    );
    for (const entry of privacy.storage.keys) {
      expect(entry.remembers.trim()).not.toBe("");
      expect(privacy.storage.kinds[entry.kind].trim()).not.toBe("");
    }
  });

  it("REQ-PRIV-07 calm and the tier are kept for the tab, the sound settings and the analytics choice between visits, and the storage probe not at all", () => {
    const kinds = Object.fromEntries(
      privacy.storage.keys.map(({ key, kind }) => [key, kind]),
    );
    expect(kinds).toEqual({
      "portfolio:calm": "session",
      "portfolio:tier": "session",
      "portfolio:sound": "local",
      "portfolio:ticks": "local",
      "portfolio:sound-hint": "local",
      "portfolio:analytics": "local",
      "portfolio:analytics-probe": "probe",
      "portfolio:analytics-card": "local",
    });
  });

  it("REQ-PRIV-06 REQ-PRIV-07 the page names the four ways to turn analytics off, in the controls' own words", () => {
    const ways = privacy.analytics.off.ways.join(" ");
    expect(privacy.analytics.off.ways).toHaveLength(4);
    expect(ways).toContain(consentCopy.card.turnOff);
    expect(ways).toMatch(/footer/);
    expect(ways).toContain(consentCopy.palette.label);
    expect(ways).toContain("Do Not Track");
    expect(privacy.analytics.off.lead).toMatch(/at once/);
    expect(privacy.analytics.off.lead).toMatch(/every open tab/);
    expect(privacy.storage.paragraphs.join(" ")).toMatch(
      /blocks storage.*analytics never starts/,
    );
  });

  it("REQ-ENG-10 REQ-PRIV-07 the page says what the field's report holds and that it never names a graphics card", () => {
    const analytics = privacy.analytics.paragraphs.join(" ");
    expect(analytics).toMatch(/rendering tier/);
    expect(analytics).toMatch(/browser family/);
    expect(analytics).toMatch(/never holds the name of a graphics card/);
  });

  it("REQ-PRIV-07 while PostHog may capture presses, the page and its first card say so, and name what an event leaves out", () => {
    // autocapture is on in the library unless the config turns it off.
    const captures =
      analyticsConfig("https://eu.i.posthog.com").autocapture !== false;
    const analytics = privacy.analytics.paragraphs.join(" ");
    expect(
      /an event each time you press a link or a button/.test(analytics),
    ).toBe(captures);
    expect(/clicks/.test(privacy.summary.cards[0].lead)).toBe(captures);
    expect(analytics).toMatch(/names the control, never what you typed/);
  });

  it("REQ-PRIV-02 REQ-LOAD-01 the page says when analytics starts, with the home page's own wait for its loader", () => {
    expect(privacy.analytics.paragraphs[0]).toMatch(
      /soon after the page's first content, or on the home page once its loading screen has gone/,
    );
  });

  it("REQ-PRIV-07 it gives no retention period and makes no legal claim, and says it is not legal advice", () => {
    expect(privacy.note).toMatch(/not legal advice/);
    expect(everyText).not.toMatch(
      /\b\d+\s+(?:day|week|month|year)s?\b|retain|retention|GDPR|CCPA|lawful|legitimate interest|compl(?:y|iant|iance)|data controller|your rights/i,
    );
  });

  it("REQ-PRIV-07 the page is dated 25 December 2026, and its route has a title, a label, a heading and an intro", () => {
    expect(privacy.updated).toEqual({
      label: "Last updated",
      date: "25 December 2026",
      iso: "2026-12-25",
    });
    expect(pages.privacy).toEqual({
      title: "Privacy",
      label: ["Privacy"],
      heading: "Privacy",
      intro:
        "What this site counts, what it keeps in your browser, and what happens to a message you send.",
    });
    expect(site.privacy).toEqual({ label: "Privacy", href: "/privacy" });
    expect(consentCopy.card.privacy.href).toBe(site.privacy.href);
    expect(privacy.questions.link).toEqual({
      label: site.email,
      href: `mailto:${site.email}`,
    });
  });

  it("REQ-HYG-06 no dash as punctuation and no exclamation mark", () => {
    const texts = strings(privacy);
    expect(texts.length).toBeGreaterThan(25);
    for (const text of texts) expect(text).not.toMatch(DASH_OR_BANG);
  });
});

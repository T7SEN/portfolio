import { readFileSync } from "node:fs";

import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyright, site } from "@/content/site";
import { soundCopy } from "@/content/sound";
import { calmStore } from "@/lib/calm-store";
import { overlayStore } from "@/lib/overlay-store";
import { colors, type ColorName } from "@/tokens/colors";
import { contrastRatio } from "@/tokens/contrast";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import { Badge } from "./badge";
import { BoxedLink } from "./boxed-link";
import { CalmMirror } from "./calm-mirror";
import { CalmToggle, type CalmToggleVariant } from "./calm-toggle";
import { Chip } from "./chip";
import { DashedBox } from "./dashed-box";
import * as hover from "./hover";
import { Label } from "./label";
import { Logo } from "./logo";
import { Panel } from "./panel";
import { PillButton, PillLink } from "./pill";
import { SiteFooter } from "./site-footer";
import { HomeLink, SiteHeader } from "./site-header";
import { SkipLink } from "./skip-link";
import { TextLink } from "./text-link";
import { Wordmark } from "./wordmark";

// The real calm store, built over a window whose OS setting the tests set.
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const query = {
    matches: false,
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  const stored = new Map<string, string>();
  const win = {
    matchMedia: () => query,
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        stored.set(key, value);
      },
      removeItem: (key: string) => {
        stored.delete(key);
      },
    },
  };
  return {
    win,
    stored,
    setSystem(next: boolean) {
      query.matches = next;
      listeners.forEach((listener) => listener());
    },
  };
});

const route = vi.hoisted(() => ({ pathname: "/work" as string | null }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
}));

const eggs = vi.hoisted(() => ({ requested: [] as string[] }));

vi.mock("@/lib/eggs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/eggs")>();
  return {
    ...actual,
    requestEgg: (egg: string) => {
      eggs.requested.push(egg);
      return { played: true } as const;
    },
  };
});

vi.mock("@/lib/calm-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/calm-store")>();
  return {
    ...actual,
    calmStore: actual.createCalmStore(device.win as unknown as Window),
  };
});

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

function arrowOf(link: Element | null) {
  return (
    link?.querySelector('[data-part="link-arrow"]') ??
    link?.querySelector('[aria-hidden="true"]') ??
    null
  );
}

/** A link's words: the box that carries its underline. */
function wordsOf(link: Element | null) {
  return link?.querySelector('[data-part="link-words"]') ?? null;
}

/** The inline box inside a link's words that draws both its lines. */
function lineOf(link: Element | null) {
  return link?.querySelector('[data-part="link-line"]') ?? null;
}

/** The text assistive technology reads: aria-hidden parts left out. */
function spokenText(element: Element | null) {
  if (element === null) return null;
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => {
    node.remove();
  });
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

function allClasses(host: Element) {
  return [host, ...host.querySelectorAll("[class]")]
    .map((node) => node.getAttribute("class") ?? "")
    .join(" ");
}

const VARIANTS: readonly CalmToggleVariant[] = ["pill", "words"];

/** The name assistive technology gives a control: its label, else its words. */
function nameOf(element: Element | null | undefined) {
  return element?.getAttribute("aria-label") ?? spokenText(element ?? null);
}

/** matchMedia on a device with a mouse; jsdom has none, which reads as touch. */
const finePointer = (media: string) => ({
  matches: media.includes("pointer: fine"),
  media,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
});

let liveHost: HTMLDivElement;
let liveRoot: Root;

function useLiveRoot() {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    liveHost = document.createElement("div");
    document.body.append(liveHost);
    liveRoot = createRoot(liveHost);
  });

  afterEach(async () => {
    await act(async () => {
      liveRoot.unmount();
    });
    overlayStore.close();
    overlayStore.takeReturnFocus();
    route.pathname = "/work";
    eggs.requested.length = 0;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });
}

async function mountLive(element: ReactElement) {
  await act(async () => {
    liveRoot.render(element);
  });
}

describe("SkipLink", () => {
  it("REQ-A11Y-02 skip link targets the main landmark", () => {
    const link = render(<SkipLink />).querySelector("a");
    expect(link?.getAttribute("href")).toBe("#main");
    expect(link?.textContent).toBe("Skip to content");
  });
});

describe("SiteHeader", () => {
  it("REQ-NAV-01 the logo link is named T7SEN, home and shows the mark and the T7SEN wordmark", () => {
    const home = render(<SiteHeader />).querySelector('a[href="/"]');

    expect(home?.getAttribute("aria-label")).toBe("T7SEN, home");
    expect(home?.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    // The visible word is part of the name, so a speech user can say it.
    expect(home?.textContent).toBe("T7SEN");
    expect(home?.getAttribute("aria-label")).toContain(home?.textContent);
    expect(classesOf(home?.querySelector("span") ?? null)).toContain(
      "font-display",
    );
  });

  it("REQ-NAV-02 the nav named Site controls holds Sound, the Ctrl K pill and Menu, in that order, after the logo link", () => {
    const header = render(<SiteHeader />);
    const nav = header.querySelector('nav[aria-label="Site controls"]');
    const buttons = [...(nav?.querySelectorAll("button") ?? [])];

    expect(header.querySelectorAll("nav")).toHaveLength(1);
    expect(buttons.map(nameOf)).toEqual([
      soundCopy.toggle.names.off,
      // No keys until a mouse or trackpad is known to be there.
      "Open the command palette",
      "Menu",
    ]);
    // Work, About, Contact and the Calm switch are not in the bar.
    expect(nav?.querySelector('[role="switch"]')).toBeNull();
    expect(
      [...header.querySelectorAll("a")].map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(["/", "#" + site.siteLinksId]);
    for (const button of buttons) {
      expect(classesOf(button)).toEqual(
        expect.arrayContaining(["min-h-11", "min-w-11"]),
      );
    }
  });

  it("REQ-NAV-02 the Ctrl K pill shows two raised key caps with a mouse from 640 px, a magnifying glass on touch and below", () => {
    const button = render(<SiteHeader />).querySelector(
      '[data-part="palette-button"]',
    );
    const caps = button?.querySelector('span[aria-hidden="true"]');
    const glass = button?.querySelector("svg");

    expect(classesOf(caps)).toContain("no-keys:hidden");
    expect([...(caps?.children ?? [])].map((cap) => cap.textContent)).toEqual([
      "Ctrl",
      "K",
    ]);
    for (const cap of caps?.children ?? []) {
      expect(classesOf(cap)).toEqual(
        expect.arrayContaining(["bg-raised", "border", "font-mono"]),
      );
    }
    expect(classesOf(glass)).toContain("keys:hidden");
    expect(glass?.getAttribute("aria-hidden")).toBe("true");
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["no-keys:size-11", "no-keys:px-0"]),
    );
    expect(button?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button?.getAttribute("aria-expanded")).toBe("false");
  });

  // globals.css draws the variants, so its two conditions are each other's
  // opposite: one of the pair always shows, never both.
  it("REQ-NAV-02 the key caps' condition and the magnifier's are one condition and its opposite", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const condition = (name: string) =>
      css.match(
        new RegExp(`@custom-variant ${name} \\(@media ([^;]+)\\);`),
      )?.[1];
    expect(condition("keys")).toBe(
      "(width >= 40rem) and (hover: hover) and (pointer: fine)",
    );
    expect(condition("no-keys")).toBe(`not all and ${condition("keys")}`);
  });

  it("REQ-NAV-03 REQ-MOT-07 Menu is its two-line icon alone, named Menu, a 44 px control on every width", () => {
    const button = render(<SiteHeader />).querySelector(
      '[data-part="menu-button"]',
    );
    const icon = button?.querySelector("svg");

    expect(icon?.querySelector("path")?.getAttribute("d")).toBe(
      "M4 9h16M4 15h10",
    );
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(button?.textContent).toBe("");
    expect(button?.getAttribute("aria-label")).toBe(site.controls.menu);
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["size-11", "px-0", "max-sm:rounded-xl"]),
    );
    expect(button?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button?.getAttribute("aria-expanded")).toBe("false");
  });

  it("REQ-NAV-01 REQ-CNT-01 with scripts off sound and the palette are hidden, and Menu is a link to the footer's site links", () => {
    const header = render(<SiteHeader />);
    const items = [...header.querySelectorAll("nav li")];
    const button = header.querySelector('[data-part="menu-button"]');
    const link = header.querySelector('[data-part="menu-link"]');

    expect(
      items.map((item) => classesOf(item).includes("noscript:hidden")),
    ).toEqual([true, true, false]);
    expect(classesOf(button?.parentElement)).toEqual(
      expect.arrayContaining(["contents", "noscript:hidden"]),
    );
    expect(classesOf(link?.parentElement)).toEqual(
      expect.arrayContaining(["hidden", "noscript:contents"]),
    );
    expect(link?.getAttribute("href")).toBe("#" + site.siteLinksId);
    expect(link?.getAttribute("aria-label")).toBe(site.controls.menu);
    expect(link?.textContent).toBe("");
    expect(
      render(<SiteFooter year={2027} />)
        .querySelector("#" + site.siteLinksId)
        ?.getAttribute("aria-label"),
    ).toBe(site.names.footer);
  });

  it("REQ-NAV-01 one row on every width: the controls never take a row of their own", () => {
    const header = render(<SiteHeader />);
    const row = header.querySelector("nav")?.parentElement ?? null;
    expect(classesOf(row)).toEqual(
      expect.arrayContaining(["flex", "flex-wrap", "py-3", "lg:py-7"]),
    );
    expect(classesOf(header.querySelector("nav"))).not.toContain("basis-full");
  });
});

describe("The bar's controls", () => {
  useLiveRoot();

  it("REQ-NAV-03 Menu opens the menu through the overlay store and says so", async () => {
    await mountLive(<SiteHeader />);
    const menu = liveHost.querySelector<HTMLButtonElement>(
      '[data-part="menu-button"]',
    );
    menu?.focus();

    await act(async () => {
      menu?.click();
    });
    expect(overlayStore.getSnapshot()).toBe("menu");
    expect(menu?.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      overlayStore.close();
    });
    expect(overlayStore.takeReturnFocus()).toBe(menu);
  });

  it("REQ-NAV-03 a second press on Menu, while the menu's code is still loading, closes it again", async () => {
    await mountLive(<SiteHeader />);
    const menu = liveHost.querySelector<HTMLButtonElement>(
      '[data-part="menu-button"]',
    );
    await act(async () => {
      menu?.click();
    });
    expect(overlayStore.getSnapshot()).toBe("menu");
    await act(async () => {
      menu?.click();
    });
    expect(overlayStore.getSnapshot()).toBeNull();
    expect(menu?.getAttribute("aria-expanded")).toBe("false");
  });

  it("REQ-NAV-04 the Ctrl K pill opens the palette", async () => {
    await mountLive(<SiteHeader />);
    const palette = liveHost.querySelector<HTMLButtonElement>(
      '[data-part="palette-button"]',
    );

    await act(async () => {
      palette?.click();
    });
    expect(overlayStore.getSnapshot()).toBe("palette");
    expect(palette?.getAttribute("aria-expanded")).toBe("true");
  });

  it("REQ-NAV-04 WCAG 2.5.3 the palette button's name holds the keys with a mouse, and promises none on touch", async () => {
    await mountLive(<SiteHeader />);
    const name = () =>
      liveHost
        .querySelector('[data-part="palette-button"]')
        ?.getAttribute("aria-label");
    expect(name()).toBe("Open the command palette");

    vi.stubGlobal("matchMedia", finePointer);
    await mountLive(<SiteHeader key="with a mouse" />);
    expect(name()).toBe("Open the command palette, Ctrl K");
  });

  it("REQ-NAV-04 on an Apple device the pill shows Command K and its name says so", async () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    vi.stubGlobal("matchMedia", finePointer);
    await mountLive(<SiteHeader />);
    const palette = liveHost.querySelector('[data-part="palette-button"]');

    expect(palette?.getAttribute("aria-label")).toBe(
      "Open the command palette, ⌘ K",
    );
    expect(palette?.textContent).toBe("⌘ K");
  });

  it("REQ-NAV-05 a long press on the logo link plays the mark egg and swallows the click; a short press plays nothing", async () => {
    vi.useFakeTimers();
    await mountLive(<HomeLink />);
    const home = liveHost.querySelector("a");
    if (home === null) throw new Error("The home link is missing");
    const press = (type: string) =>
      home.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          button: 0,
          pointerId: 1,
        }),
      );
    // A click that nothing stopped would make next/link navigate, which
    // this test has no router for, so a listener on the parent records it.
    const reached: string[] = [];
    liveHost.addEventListener("click", (event) => {
      reached.push(event.defaultPrevented ? "stopped" : "followed");
      event.preventDefault();
    });
    const click = () =>
      home.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );

    press("pointerdown");
    vi.advanceTimersByTime(600);
    press("pointerup");
    expect(eggs.requested).toEqual(["mark"]);
    expect(click()).toBe(false);
    expect(reached).toEqual([]);

    press("pointerdown");
    vi.advanceTimersByTime(200);
    press("pointerup");
    click();
    expect(eggs.requested).toEqual(["mark"]);
    expect(reached).toHaveLength(1);
  });

  it("REQ-A11Y-02 the logo link marks the home page as the current page, and no other", async () => {
    route.pathname = "/";
    await mountLive(<HomeLink />);
    expect(liveHost.querySelector("a")?.getAttribute("aria-current")).toBe(
      "page",
    );
    route.pathname = "/about";
    await mountLive(<HomeLink className="x" />);
    expect(liveHost.querySelector("a")?.hasAttribute("aria-current")).toBe(
      false,
    );
  });
});

describe("CalmToggle", () => {
  let container: HTMLDivElement;
  let root: Root;

  function switches() {
    return [...container.querySelectorAll('[role="switch"]')];
  }

  function first() {
    const found = switches()[0];
    if (found === undefined) throw new Error("The switch is missing");
    return found as HTMLButtonElement;
  }

  async function click(target: HTMLElement = first()) {
    await act(async () => {
      target.click();
    });
  }

  async function mount(element: ReactElement) {
    await act(async () => {
      root.render(element);
    });
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    device.setSystem(false);
    calmStore.setChosen(false);
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it.each(VARIANTS)(
    "REQ-A11Y-04 the %s form is an unchecked switch named Calm mode in the static HTML",
    (variant) => {
      const toggle = render(<CalmToggle variant={variant} />).querySelector(
        "button",
      );

      expect(toggle?.getAttribute("type")).toBe("button");
      expect(toggle?.getAttribute("role")).toBe("switch");
      expect(toggle?.getAttribute("aria-checked")).toBe("false");
      expect(toggle?.hasAttribute("aria-pressed")).toBe(false);
      expect(toggle?.hasAttribute("aria-describedby")).toBe(false);
      expect(spokenText(toggle ?? null)).toBe("Calm mode");
      expect(classesOf(toggle ?? null)).toEqual(
        expect.arrayContaining(["min-h-11", "min-w-11", "rounded-full"]),
      );
    },
  );

  it("REQ-A11Y-04 the hero form shows a track with a knob; the footer form says its state in words", () => {
    const host = render(
      <>
        <CalmToggle variant="pill" />
        <CalmToggle variant="words" />
      </>,
    );
    const [pill, words] = [...host.querySelectorAll("button")];

    const knob = pill?.querySelector('[aria-hidden="true"] > span');
    expect(classesOf(knob ?? null)).toEqual(
      expect.arrayContaining(["bg-muted", "group-aria-checked:bg-glow"]),
    );
    expect(pill?.textContent).toBe("Calm mode");
    expect(words?.textContent).toBe("Calm mode off");
    expect(words?.querySelector('[aria-hidden="true"]')?.textContent).toBe(
      " off",
    );
  });

  it.each(VARIANTS)(
    "REQ-A11Y-04 the %s form is hidden with scripts off, where it would do nothing",
    (variant) => {
      const toggle = render(<CalmToggle variant={variant} />).querySelector(
        "button",
      );
      expect(classesOf(toggle)).toContain("noscript:hidden");
    },
  );

  it("REQ-I18N-01 the knob moves along the inline axis, so it mirrors on right-to-left pages", () => {
    const knob = render(<CalmToggle variant="pill" />).querySelector(
      '[aria-hidden="true"] > span',
    );
    expect(classesOf(knob)).toEqual(
      expect.arrayContaining([
        "start-[3px]",
        "group-aria-checked:start-[17px]",
      ]),
    );
  });

  it("REQ-A11Y-04 a click turns calm on for the visit and a second click turns it off", async () => {
    await mount(<CalmToggle variant="pill" />);

    await click();
    expect(first().getAttribute("aria-checked")).toBe("true");
    expect(calmStore.getSnapshot().chosen).toBe(true);
    expect(device.stored.get("portfolio:calm")).toBe("on");

    await click();
    expect(first().getAttribute("aria-checked")).toBe("false");
    expect(calmStore.getSnapshot().calm).toBe(false);
    expect(device.stored.has("portfolio:calm")).toBe(false);
  });

  it("REQ-A11Y-04 the hero and footer forms share one store and always agree", async () => {
    await mount(
      <>
        <CalmToggle variant="pill" />
        <CalmToggle variant="words" />
      </>,
    );
    const [, words] = switches() as HTMLButtonElement[];
    if (words === undefined) throw new Error("The footer form is missing");

    await click(words);
    expect(switches().map((node) => node.getAttribute("aria-checked"))).toEqual(
      ["true", "true"],
    );
    expect(words.textContent).toBe("Calm mode on");

    await click();
    expect(switches().map((node) => node.getAttribute("aria-checked"))).toEqual(
      ["false", "false"],
    );
    expect(words.textContent).toBe("Calm mode off");
  });

  it("REQ-A11Y-03 while the OS asks for reduced motion every form shows on, says why and stays on", async () => {
    await mount(
      <>
        <CalmToggle variant="pill" />
        <CalmToggle variant="words" />
      </>,
    );
    await act(async () => {
      device.setSystem(true);
    });

    for (const toggle of switches() as HTMLButtonElement[]) {
      const noteId = toggle.getAttribute("aria-describedby");
      const note = noteId === null ? null : document.getElementById(noteId);

      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(toggle.disabled).toBe(false);
      expect(note?.hidden).toBe(true);
      expect(note?.textContent).toBe(
        "Your device asks for reduced motion, so calm stays on.",
      );
    }

    await click();
    expect(first().getAttribute("aria-checked")).toBe("true");
    expect(calmStore.getSnapshot().chosen).toBe(false);
  });

  it("REQ-A11Y-03 the explanation leaves when the OS setting does", async () => {
    await mount(<CalmToggle />);
    await act(async () => {
      device.setSystem(true);
    });
    await act(async () => {
      device.setSystem(false);
    });

    expect(first().getAttribute("aria-checked")).toBe("false");
    expect(first().hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("SiteFooter", () => {
  it("REQ-A11Y-02 the nav named Footer links Work, Making-of, About, Contact, v1 archive and GitHub", () => {
    const footer = render(<SiteFooter year={2027} />);
    const nav = footer.querySelector('nav[aria-label="Footer"]');
    const links = [...(nav?.querySelectorAll("a") ?? [])];

    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/work",
      "/work/making-of",
      "/about",
      "/contact",
      "/v1",
      "https://github.com/T7SEN",
    ]);
    expect(links.map((link) => link.textContent)).toEqual([
      "Work→",
      "Making-of→",
      "About→",
      "Contact→",
      "v1 archive→",
      "GitHub↗",
    ]);
  });

  it("REQ-A11Y-02 arrows to pages of this site show on hover and focus only; GitHub's up-right arrow shows at rest", () => {
    const links = [
      ...render(<SiteFooter year={2027} />).querySelectorAll("nav a"),
    ];
    const github = links.pop();

    for (const link of links) {
      expect(arrowOf(link)?.className).toContain("opacity-0");
      expect(classesOf(link)).toContain("min-h-11");
    }
    expect(arrowOf(github ?? null)?.className).not.toContain("opacity-0");
  });

  it("REQ-NAV-01 the footer shows the wordmark, the tagline and the copyright row", () => {
    const footer = render(<SiteFooter year={2027} />);
    const paragraphs = [...footer.querySelectorAll("p")].map(
      (node) => node.textContent,
    );

    expect(paragraphs).toEqual(["T7SEN", site.tagline, "© 2027 T7SEN"]);
    expect(copyright(2027)).toBe("© 2027 T7SEN");
  });

  it("REQ-NAV-01 the copyright year is the year the page is built", () => {
    const footer = render(<SiteFooter />);
    expect(footer.textContent).toContain(`© ${new Date().getFullYear()} T7SEN`);
  });

  it("REQ-NAV-04 REQ-SND-01 the footer holds the Sound pill beside the Calm pill, and the way into the palette in the copyright row", () => {
    const footer = render(<SiteFooter year={2027} />);
    const sound = footer.querySelector('[data-part="sound-pill"]');
    const invite = footer.querySelector('[data-part="palette-invite"]');

    expect(nameOf(sound)).toBe(soundCopy.toggle.names.off);
    expect(sound?.textContent).toContain(soundCopy.toggle.words.off);
    expect(sound?.getAttribute("aria-expanded")).toBe("false");
    // The pill and its panel join the row, the panel opening in place on a
    // line of its own under the pills.
    const box = sound?.parentElement;
    expect(classesOf(box)).toEqual(["contents"]);
    expect(classesOf(box?.parentElement)).toEqual(
      expect.arrayContaining(["contents", "noscript:hidden"]),
    );
    expect(box?.parentElement?.nextElementSibling?.getAttribute("role")).toBe(
      "switch",
    );
    expect(invite?.tagName).toBe("BUTTON");
    expect(invite?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(classesOf(invite)).toEqual(
      expect.arrayContaining(["noscript:hidden", "min-h-11"]),
    );
    expect(invite?.parentElement?.firstElementChild?.textContent).toBe(
      "© 2027 T7SEN",
    );
  });

  it("REQ-A11Y-04 the footer's Calm pill is a switch that says its state in words", () => {
    const toggle = render(<SiteFooter year={2027} />).querySelector(
      '[role="switch"]',
    );
    expect(toggle?.textContent).toBe("Calm mode off");
    expect(spokenText(toggle)).toBe("Calm mode");
  });

  it("REQ-PRIV-06 the footer holds the analytics switch beside the Calm pill, hidden with scripts off", () => {
    const footer = render(<SiteFooter year={2027} />);
    const control = footer.querySelector('[data-part="analytics-control"]');

    expect(control?.tagName).toBe("BUTTON");
    expect(control?.getAttribute("role")).toBe("switch");
    // The static HTML assumes the default, analytics on.
    expect(control?.getAttribute("aria-checked")).toBe("true");
    expect(control?.textContent).toBe("Analytics on");
    expect(
      control?.previousElementSibling?.previousElementSibling?.textContent,
    ).toBe("Calm mode off");
    expect(classesOf(control)).toEqual(
      expect.arrayContaining(["noscript:hidden", "min-h-11", "min-w-11"]),
    );
  });

  it("REQ-PRIV-07 REQ-A11Y-02 the copyright row ends with the Privacy link, a 44 px target that works with scripts off", () => {
    const footer = render(<SiteFooter year={2027} />);
    const link = footer.querySelector('a[href="/privacy"]');

    expect(wordsOf(link)?.textContent).toBe(site.privacy.label);
    expect(classesOf(wordsOf(link))).toContain("[--line-rest:100%]");
    expect(classesOf(link)).toEqual(
      expect.arrayContaining(["min-h-11", "text-muted", "sm:justify-self-end"]),
    );
    expect(classesOf(link)).not.toContain("noscript:hidden");
    expect(link?.parentElement?.firstElementChild?.textContent).toBe(
      "© 2027 T7SEN",
    );
    // Not one of the site links the bar's Menu points at with scripts off.
    expect(link?.closest("nav")).toBeNull();
  });
});

describe("TextLink", () => {
  it.each([
    ["/work", "→"],
    ["#main", "→"],
    ["https://github.com", "↗"],
    ["//example.com", "↗"],
  ])(
    "REQ-A11Y-02 %s gets the arrow %s, hidden from screen readers",
    (href, glyph) => {
      const link = render(<TextLink href={href}>Text</TextLink>).querySelector(
        "a",
      );
      expect(link?.getAttribute("href")).toBe(href);
      expect(arrowOf(link)?.textContent).toBe(glyph);
      expect(arrowOf(link)?.className).not.toContain("opacity-0");
      expect(spokenText(link)).toBe("Text");
    },
  );

  it("REQ-A11Y-06 two link weights: the main link in text colour with a glow arrow, the second muted; both underlined and brightening on hover", () => {
    const host = render(
      <>
        <TextLink href="/work/archelab">Read the case study</TextLink>
        <TextLink href="https://arche-lab.tech" variant="muted">
          arche-lab.tech
        </TextLink>
      </>,
    );
    const [main, second] = [...host.querySelectorAll("a")];

    expect(classesOf(main ?? null)).toEqual(
      expect.arrayContaining(["text-text", "hover:text-paper"]),
    );
    expect(classesOf(wordsOf(main ?? null))).toContain("[--line-rest:100%]");
    expect(arrowOf(main ?? null)?.className).toContain("text-glow");
    expect(classesOf(second ?? null)).toEqual(
      expect.arrayContaining(["text-muted", "hover:text-paper"]),
    );
    expect(classesOf(wordsOf(second ?? null))).toContain("[--line-rest:100%]");
    expect(arrowOf(second ?? null)?.className).not.toContain("text-glow");
  });

  it("REQ-A11Y-06 the underline is on the words alone, never under the arrow, however the link is laid out", () => {
    const host = render(
      <>
        <TextLink href="/work/archelab" className="inline-flex min-h-11">
          Read the case study
        </TextLink>
        <TextLink
          href="https://coup.example"
          variant="muted"
          className="inline-flex min-h-11"
        >
          Play it
        </TextLink>
        <TextLink href="/about" variant="footer">
          About
        </TextLink>
      </>,
    );
    const [main, second, footer] = [...host.querySelectorAll("a")];
    for (const link of [main, second]) {
      const anchor = link ?? null;
      // A flex link makes its arrow a flex item, which would take the
      // link's own underline. The underline is drawn inside the words, as a
      // background a text decoration would paint over (REQ-MOT-04).
      expect(classesOf(anchor)).not.toContain("underline");
      expect(classesOf(arrowOf(anchor))).not.toContain("underline");
      const words = wordsOf(anchor);
      expect(classesOf(words)).toContain("[--line-rest:100%]");
      expect(classesOf(words)).not.toContain("underline");
      expect(lineOf(anchor)?.parentElement).toBe(words);
      expect(words?.contains(arrowOf(anchor))).toBe(false);
    }
    expect(wordsOf(main ?? null)?.textContent).toBe("Read the case study");
    expect(wordsOf(second ?? null)?.textContent).toBe("Play it");
    // The footer's links have no underline at all.
    expect(classesOf(wordsOf(footer ?? null))).not.toContain(
      "[--line-rest:100%]",
    );
    expect(classesOf(footer ?? null)).not.toContain("underline");
  });

  it("REQ-A11Y-06 classes for the words reach the words' own box", () => {
    const link = render(
      <TextLink href="/work" wordsClassName="max-sm:[--line-rest:0%]">
        Work
      </TextLink>,
    ).querySelector("a");
    expect(classesOf(wordsOf(link))).toEqual(
      expect.arrayContaining(["[--line-rest:100%]", "max-sm:[--line-rest:0%]"]),
    );
  });

  it("REQ-MOT-04 hover and focus draw a 2 px glow line over the underline from the inline start, and the arrow nudges 4 px on", () => {
    const link = render(
      <TextLink href="/work/archelab">Read the case study</TextLink>,
    ).querySelector("a");
    const line = lineOf(link);

    expect(classesOf(link)).toEqual(
      expect.arrayContaining(["group/link", "active:text-paper"]),
    );
    expect(line?.textContent).toBe("Read the case study");
    expect(classesOf(line)).toEqual(
      expect.arrayContaining([
        "[background-size:var(--line-draw,0%)_2px,var(--line-rest,0%)_1px]",
        "group-hover/link:[--line-draw:100%]",
        "group-focus-visible/link:[--line-draw:100%]",
        "group-active/link:[--line-draw:100%]",
        "group-hover/link:duration-450",
        "duration-300",
      ]),
    );
    expect(classesOf(arrowOf(link))).toEqual(
      expect.arrayContaining([
        "group-hover/link:transform-[translateX(4px)]",
        "group-focus-visible/link:transform-[translateX(4px)]",
      ]),
    );
  });

  it("REQ-I18N-01 the glow line draws from the inline start, so from the right on a right-to-left page, and the arrow's nudge mirrors with it", () => {
    const link = render(<TextLink href="/about">About</TextLink>).querySelector(
      "a",
    );

    expect(classesOf(lineOf(link))).toEqual(
      expect.arrayContaining([
        "[--line-start:0%]",
        "[--line-end:100%]",
        "rtl:[--line-start:100%]",
        "rtl:[--line-end:0%]",
        "group-hover/link:[background-position-x:var(--line-start),0]",
      ]),
    );
    // A transform, not translate: the arrow's own mirror turns it too.
    expect(classesOf(arrowOf(link))).toContain("rtl:-scale-x-100");
    expect(arrowOf(link)?.className).not.toMatch(/translate-x/);
  });

  it("REQ-A11Y-03 REQ-A11Y-04 in calm mode the line never draws, it fades in whole, and the arrow stays put; under reduced motion too", () => {
    const link = render(<TextLink href="/about">About</TextLink>).querySelector(
      "a",
    );

    expect(classesOf(lineOf(link))).toEqual(
      expect.arrayContaining([
        "calm:[--line-draw:100%]!",
        "calm:from-transparent",
        "calm:group-hover/link:from-glow",
        "calm:group-focus-visible/link:from-glow",
      ]),
    );
    expect(classesOf(arrowOf(link))).toEqual(
      expect.arrayContaining([
        "calm:transform-none!",
        "motion-reduce:transform-none!",
      ]),
    );
  });

  it("REQ-MOT-04 footer links draw the glow line with no underline at rest, and show their arrow as it nudges", () => {
    const link = render(
      <TextLink href="/about" variant="footer">
        About
      </TextLink>,
    ).querySelector("a");

    expect(classesOf(wordsOf(link))).not.toContain("[--line-rest:100%]");
    expect(classesOf(lineOf(link))).toContain(
      "group-hover/link:[--line-draw:100%]",
    );
    expect(classesOf(arrowOf(link))).toEqual(
      expect.arrayContaining([
        "opacity-0",
        "group-hover/link:opacity-100",
        "group-focus-visible/link:opacity-100",
        "group-hover/link:transform-[translateX(4px)]",
      ]),
    );
  });

  it("REQ-I18N-01 the arrow mirrors on right-to-left pages", () => {
    const link = render(<TextLink href="/about">About</TextLink>).querySelector(
      "a",
    );
    expect(arrowOf(link)?.className).toContain("rtl:-scale-x-100");
  });

  it("REQ-A11Y-01 a label for assistive technology reaches the link", () => {
    const link = render(
      <TextLink href="/work/coup-online" aria-label="Full study, Coup Online">
        Full study
      </TextLink>,
    ).querySelector("a");
    expect(link?.getAttribute("aria-label")).toBe("Full study, Coup Online");
  });
});

describe("Label", () => {
  it("REQ-A11Y-02 a home chapter label shows 01 / Field in capitals and reads as Field", () => {
    const label = render(
      <Label as="h2" number="01" parts={["Field"]} />,
    ).querySelector("h2");

    expect(label?.textContent).toBe("01 / Field");
    expect(spokenText(label)).toBe("Field");
    expect(classesOf(label)).toEqual(
      expect.arrayContaining(["font-mono", "uppercase", "text-muted"]),
    );
  });

  it("REQ-A11Y-02 words are joined by a middle dot that a screen reader skips, never running the words together", () => {
    const label = render(<Label parts={["All work", "No 3D"]} />).querySelector(
      "p",
    );

    expect(label?.textContent).toBe("All work · No 3D");
    expect(spokenText(label)).toBe("All work No 3D");
  });

  it("REQ-A11Y-06 the eyebrow is violet and the chosen item's label glow", () => {
    const host = render(
      <>
        <Label parts={["Software Architect"]} tone="violet" size="md" />
        <Label parts={["2", "Velocity"]} tone="glow" />
      </>,
    );
    const [eyebrow, chosen] = [...host.querySelectorAll("p")];
    expect(classesOf(eyebrow ?? null)).toContain("text-violet");
    expect(classesOf(chosen ?? null)).toContain("text-glow");
  });
});

describe("Pills", () => {
  it("REQ-NAV-01 the primary pill is lavender with void text and a forward arrow", () => {
    const link = render(
      <PillLink href="/work" variant="primary" size="lg">
        See the work
      </PillLink>,
    ).querySelector("a");
    const icon = link?.querySelector("svg");

    expect(link?.getAttribute("href")).toBe("/work");
    expect(spokenText(link ?? null)).toBe("See the work");
    expect(classesOf(link ?? null)).toEqual(
      expect.arrayContaining([
        "bg-glow",
        "text-void",
        "rounded-full",
        "min-h-13",
        "hover:bg-paper",
      ]),
    );
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.querySelector("path")?.getAttribute("d")).toBe(
      "M5 12h14M13 6l6 6-6 6",
    );
    expect(link?.lastElementChild).toBe(icon);
  });

  it("REQ-I18N-01 a pill to another site carries the up-right arrow, and both mirror on right-to-left pages", () => {
    const host = render(
      <>
        <PillLink href="https://github.com/T7SEN" arrow="auto">
          GitHub
        </PillLink>
        <PillLink href="/work" arrow="auto">
          Work
        </PillLink>
      </>,
    );
    const [out, forward] = [...host.querySelectorAll("svg")];

    expect(out?.querySelector("path")?.getAttribute("d")).toBe(
      "M7 17 17 7M8 7h9v9",
    );
    for (const icon of [out, forward]) {
      expect(icon?.getAttribute("class")).toContain("rtl:-scale-x-100");
    }
  });

  it("REQ-NAV-01 Skip intro is a small mono pill with a down arrow before the words", () => {
    const link = render(
      <PillLink href="#work" variant="quiet" size="sm" arrow="down">
        Skip intro
      </PillLink>,
    ).querySelector("a");
    const icon = link?.firstElementChild;

    expect(icon?.tagName.toLowerCase()).toBe("svg");
    expect(icon?.getAttribute("class")).not.toContain("rtl:-scale-x-100");
    expect(classesOf(link ?? null)).toEqual(
      expect.arrayContaining(["font-mono", "min-h-11", "min-w-11"]),
    );
  });

  it("REQ-A11Y-02 outline pills carry no arrow unless asked, and pill buttons are buttons", () => {
    const host = render(
      <>
        <PillLink href="/contact">Send a message</PillLink>
        <PillButton variant="quiet" size="sm">
          Copy
        </PillButton>
      </>,
    );
    const link = host.querySelector("a");
    const button = host.querySelector("button");

    expect(link?.querySelector("svg")).toBeNull();
    expect(classesOf(link)).toContain("border");
    expect(button?.getAttribute("type")).toBe("button");
    expect(classesOf(button)).toEqual(
      expect.arrayContaining(["min-h-11", "min-w-11", "rounded-full"]),
    );
  });
});

describe("Pill motion", () => {
  it("REQ-MOT-04 every pill lifts 2 px on hover and keyboard focus and sinks back to 97 percent on a press", () => {
    const host = render(
      <>
        <PillLink href="/work" variant="primary" size="lg">
          See the work
        </PillLink>
        <PillLink href="/contact">Send a message</PillLink>
        <PillButton variant="quiet" size="sm">
          Copy
        </PillButton>
      </>,
    );

    for (const pill of host.querySelectorAll("a, button")) {
      expect(classesOf(pill)).toEqual(
        expect.arrayContaining([
          "group/pill",
          "hover:-translate-y-0.5",
          "focus-visible:-translate-y-0.5",
          "active:translate-y-0",
          "active:scale-97",
          "min-w-11",
        ]),
      );
      // The colours change over 150 ms; the movement and the glow have their
      // own times.
      expect(pill.className).toContain("color_150ms");
      expect(classesOf(pill)).not.toContain("transition-colors");
    }
  });

  it("REQ-MOT-04 an outline or quiet pill glows with a faint 1 px glow ring; the primary pill's glow is stronger, with no ring", () => {
    const host = render(
      <>
        <PillLink href="/work" variant="primary" size="lg">
          See the work
        </PillLink>
        <PillLink href="/contact">Send a message</PillLink>
      </>,
    );
    const [primary, outline] = [...host.querySelectorAll("a")];

    expect(classesOf(outline)).toEqual(
      expect.arrayContaining([
        "hover:ring-1",
        "hover:ring-glow/25",
        "focus-visible:ring-glow/25",
        "active:ring-0",
      ]),
    );
    expect(outline?.className).toContain(
      "hover:shadow-[0_10px_24px_-12px_color-mix(in_oklab,var(--color-glow)_70%,transparent)]",
    );
    expect(primary?.className).toContain(
      "hover:shadow-[0_12px_30px_-10px_color-mix(in_oklab,var(--color-glow)_85%,transparent)]",
    );
    expect(classesOf(primary)).not.toContain("hover:ring-1");
  });

  it("REQ-MOT-04 a forward or out arrow nudges 3 px on; Skip intro's down arrow does not", () => {
    const host = render(
      <>
        <PillLink href="/work" variant="primary" size="lg">
          See the work
        </PillLink>
        <PillLink href="https://github.com/T7SEN" arrow="auto">
          GitHub
        </PillLink>
        <PillLink href="#work" variant="quiet" size="sm" arrow="down">
          Skip intro
        </PillLink>
      </>,
    );
    const [forward, out, down] = [...host.querySelectorAll("svg")];

    for (const icon of [forward, out]) {
      expect(classesOf(icon)).toEqual(
        expect.arrayContaining([
          "group-hover/pill:transform-[translateX(3px)]",
          "group-focus-visible/pill:transform-[translateX(3px)]",
          "rtl:-scale-x-100",
        ]),
      );
    }
    expect(down?.getAttribute("class")).not.toContain("translateX");
  });

  it("REQ-A11Y-03 REQ-A11Y-04 calm mode and reduced motion keep a pill's colour and glow and drop its lift, press and nudge; a disabled pill stays put", () => {
    const host = render(
      <PillButton variant="primary" size="lg" disabled>
        Send message
      </PillButton>,
    );
    const button = host.querySelector("button");

    expect(classesOf(button)).toEqual(
      expect.arrayContaining([
        "calm:translate-none!",
        "calm:scale-none!",
        "motion-reduce:translate-none!",
        "motion-reduce:scale-none!",
        "disabled:translate-none!",
        "disabled:shadow-none!",
      ]),
    );
    expect(hover.PILL_ARROW.split(" ")).toEqual(
      expect.arrayContaining([
        "calm:transform-none!",
        "motion-reduce:transform-none!",
        "group-disabled/pill:transform-none!",
      ]),
    );
  });

  it("REQ-MOT-04 the bar's Sound, Ctrl K and Menu, the hero's and footer's Calm switch and the footer's Sound and Analytics pills all move as pills", () => {
    const host = render(
      <>
        <SiteHeader />
        <SiteFooter year={2027} />
        <CalmToggle variant="pill" />
      </>,
    );
    const controls = [
      ...host.querySelectorAll('nav[aria-label="Site controls"] button'),
      ...host.querySelectorAll('[role="switch"]'),
      ...host.querySelectorAll('[data-part="sound-pill"]'),
    ];

    expect(controls.length).toBeGreaterThanOrEqual(7);
    for (const control of controls) {
      expect(classesOf(control)).toEqual(
        expect.arrayContaining(["group/pill", "hover:-translate-y-0.5"]),
      );
    }
  });

  it("REQ-MOT-04 the boxed link lifts and glows as a pill, and its arrow nudges on", () => {
    const link = render(
      <BoxedLink href="/work" note="No 3D · Static HTML">
        Open the full index
      </BoxedLink>,
    ).querySelector("a");

    expect(classesOf(link)).toEqual(
      expect.arrayContaining([
        "group/pill",
        "hover:-translate-y-0.5",
        "active:scale-97",
        "hover:ring-glow/25",
      ]),
    );
    expect(classesOf(arrowOf(link?.firstElementChild ?? null))).toContain(
      "group-hover/pill:transform-[translateX(3px)]",
    );
  });

  it("REQ-I18N-01 the hover classes use no physical left or right utility", () => {
    const all = Object.values(hover)
      .filter((value): value is string => typeof value === "string")
      .join(" ");
    expect(all.length).toBeGreaterThan(0);
    expect(findPhysicalClasses(all)).toEqual([]);
  });
});

describe("The calm mirror", () => {
  useLiveRoot();

  afterEach(() => {
    device.setSystem(false);
    calmStore.setChosen(false);
    document.documentElement.removeAttribute("data-calm");
  });

  it("REQ-CNT-01 it renders nothing, so the static HTML has no data-calm", () => {
    expect(renderToStaticMarkup(<CalmMirror />)).toBe("");
    expect(document.documentElement.hasAttribute("data-calm")).toBe(false);
  });

  it("REQ-A11Y-04 once running it mirrors calm on the html element: on with the toggle, off again with it", async () => {
    await mountLive(<CalmMirror />);
    const html = document.documentElement;
    expect(html.hasAttribute("data-calm")).toBe(false);

    await act(async () => {
      calmStore.setChosen(true);
    });
    expect(html.getAttribute("data-calm")).toBe("");

    await act(async () => {
      calmStore.setChosen(false);
    });
    expect(html.hasAttribute("data-calm")).toBe(false);
  });

  it("REQ-A11Y-03 the OS setting reaches it too, and it goes when the page tears it down", async () => {
    await mountLive(<CalmMirror />);
    const html = document.documentElement;

    await act(async () => {
      device.setSystem(true);
    });
    expect(html.getAttribute("data-calm")).toBe("");

    await act(async () => {
      liveRoot.unmount();
    });
    expect(html.hasAttribute("data-calm")).toBe(false);
    liveRoot = createRoot(liveHost);
  });

  it("REQ-A11Y-04 the footer holds it, on every page", async () => {
    await mountLive(<SiteFooter year={2027} />);
    await act(async () => {
      calmStore.setChosen(true);
    });
    expect(document.documentElement.getAttribute("data-calm")).toBe("");
  });
});

describe("Chips, badges, panels and boxes", () => {
  it("REQ-A11Y-06 a chip is a small mono pill with a hairline border, a list item inside a stack", () => {
    const chip = render(
      <ul>
        <Chip as="li">three.js r187</Chip>
      </ul>,
    ).querySelector("li");

    expect(chip?.textContent).toBe("three.js r187");
    expect(classesOf(chip)).toEqual(
      expect.arrayContaining([
        "rounded-full",
        "border",
        "font-mono",
        "text-muted",
      ]),
    );
  });

  it("REQ-A11Y-06 Short-form is a plain muted pill; In progress is violet with an open circle", () => {
    const host = render(
      <>
        <Badge>Short-form</Badge>
        <Badge tone="progress">In progress</Badge>
      </>,
    );
    const [plain, progress] = [...host.children];

    expect(plain?.textContent).toBe("Short-form");
    expect(classesOf(plain ?? null)).toEqual(
      expect.arrayContaining(["text-muted", "uppercase", "font-mono"]),
    );
    expect(plain?.querySelector("span")).toBeNull();
    expect(spokenText(progress ?? null)).toBe("In progress");
    expect(classesOf(progress ?? null)).toContain("text-violet");
    expect(
      progress?.querySelector('[aria-hidden="true"]')?.getAttribute("class"),
    ).toContain("rounded-full");
  });

  it("REQ-A11Y-06 a panel has its own fill, a hairline border and 16 px corners, raised a step lighter", () => {
    const host = render(
      <>
        <Panel as="article" aria-labelledby="study-title">
          Card
        </Panel>
        <Panel as="blockquote" tone="raised" padding="md">
          Quote
        </Panel>
      </>,
    );
    const card = host.querySelector("article");
    const quote = host.querySelector("blockquote");

    expect(card?.getAttribute("aria-labelledby")).toBe("study-title");
    expect(classesOf(card)).toEqual(
      expect.arrayContaining(["bg-surface", "border", "rounded-2xl"]),
    );
    expect(classesOf(quote)).toEqual(
      expect.arrayContaining(["bg-raised", "rounded-2xl"]),
    );
  });

  it("REQ-NAV-01 the boxed link holds its words and a muted mono note, all one target", () => {
    const link = render(
      <BoxedLink href="/work" note="No 3D · Static HTML">
        Open the full index
      </BoxedLink>,
    ).querySelector("a");
    const [words, , note] = [...(link?.children ?? [])];

    expect(link?.getAttribute("href")).toBe("/work");
    // The two lines never run together in the link's name.
    expect(spokenText(link ?? null)).toBe(
      "Open the full index, No 3D · Static HTML",
    );
    expect(arrowOf(words ?? null)?.textContent).toBe("→");
    expect(classesOf(note ?? null)).toEqual(
      expect.arrayContaining(["font-mono", "uppercase", "text-muted"]),
    );
    expect(classesOf(link ?? null)).toEqual(
      expect.arrayContaining(["min-h-11", "border"]),
    );
  });

  it("REQ-A11Y-06 the dashed box is a dashed hairline", () => {
    const host = render(<DashedBox>Spam check</DashedBox>);

    expect(classesOf(host.querySelector("div"))).toContain("border-dashed");
  });

  it("REQ-NAV-01 the wordmark is Unbounded Bold text", () => {
    const mark = render(<Wordmark />).querySelector("span");
    expect(mark?.textContent).toBe("T7SEN");
    expect(classesOf(mark)).toEqual(
      expect.arrayContaining(["font-display", "font-bold"]),
    );
  });
});

describe("Colour and direction", () => {
  // The text and background pairings the chrome and the shared pieces draw,
  // with the ratio WCAG 2.2 asks of each; pairsInUse in src/tokens/contrast.ts
  // is the whole site's list.
  const PAIRS: ReadonlyArray<[ColorName, ColorName, number, string]> = [
    ["text", "void", 4.5, "links, pills and the wordmark"],
    ["muted", "void", 4.5, "labels, the tagline, the copyright"],
    ["paper", "void", 4.5, "link hover"],
    ["glow", "void", 4.5, "link arrows, the Calm state word"],
    ["violet", "void", 4.5, "the eyebrow, In progress"],
    ["void", "glow", 4.5, "the primary pill"],
    ["void", "paper", 4.5, "the primary pill on hover"],
    ["text", "surface", 4.5, "text in panels"],
    ["muted", "surface", 4.5, "chips and badges on cards"],
    ["violet", "surface", 4.5, "In progress on a card"],
    ["paper", "surface", 4.5, "link hover in panels"],
    ["text", "raised", 4.5, "a raised panel"],
    ["muted", "raised", 4.5, "the sound panel's lines, the Calm knob when off"],
    ["danger", "raised", 4.5, "a sound setting's failure line"],
    ["glow", "raised", 3, "the Calm knob and track ring when on"],
  ];

  it.each(PAIRS)(
    "REQ-A11Y-06 %s on %s meets %d to 1 (%s)",
    (foreground, background, needs) => {
      expect(
        contrastRatio(colors[foreground], colors[background]),
      ).toBeGreaterThanOrEqual(needs);
    },
  );

  function everything() {
    return render(
      <>
        <SiteHeader />
        <SiteFooter year={2027} />
        <Label number="01" parts={["Field"]} />
        <PillLink href="/work" variant="primary" size="lg">
          See the work
        </PillLink>
        <PillLink href="#work" variant="quiet" size="sm" arrow="down">
          Skip intro
        </PillLink>
        <CalmToggle variant="pill" />
        <CalmToggle variant="words" />
        <Chip>GSAP</Chip>
        <Badge tone="progress">In progress</Badge>
        <Panel tone="raised">Panel</Panel>
        <BoxedLink href="/work" note="No 3D">
          Open the full index
        </BoxedLink>
        <DashedBox>Spam check</DashedBox>
      </>,
    );
  }

  it("REQ-A11Y-06 colours come only from the tokens", () => {
    const tokens = new Set<string>(Object.keys(colors));
    const used = allClasses(everything())
      .split(/\s+/)
      .map((name) => name.slice(name.lastIndexOf(":") + 1))
      .flatMap((name) => {
        const match =
          /^-?(?:bg|text|border|decoration)-([a-z]+(?:-[a-z]+)*)(?:\/\d+)?$/.exec(
            name,
          );
        return match?.[1] === undefined ? [] : [match[1]];
      });
    const notColours = new Set([
      "xs",
      "sm",
      "base",
      "lg",
      "xl",
      "label",
      "center",
      "dashed",
      "t",
      "current",
      "start",
      "end",
    ]);

    expect(used.length).toBeGreaterThan(0);
    for (const name of used.filter((value) => !notColours.has(value))) {
      expect(tokens.has(name), name).toBe(true);
    }
    expect(allClasses(everything())).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("REQ-I18N-01 the chrome and the shared pieces use no physical left or right utility", () => {
    expect(findPhysicalClasses(allClasses(everything()))).toEqual([]);
  });
});

describe("Logo", () => {
  it("REQ-NAV-02 REQ-A11Y-02 the mark is hidden from screen readers in both its variants", () => {
    const host = render(
      <>
        <Logo variant="light" />
        <Logo variant="purple" />
      </>,
    );
    const marks = [...host.querySelectorAll("svg")];
    expect(marks).toHaveLength(2);
    for (const mark of marks) {
      expect(mark.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("REQ-NAV-02 every variant fills by attribute, never by class or style", () => {
    const host = render(
      <>
        <Logo variant="light" />
        <Logo variant="purple" />
      </>,
    );
    const fills = [...host.querySelectorAll("polygon")].map((polygon) =>
      polygon.getAttribute("fill"),
    );
    expect(fills[0]).toBe("currentColor");
    expect(fills[1]).toMatch(/^url\(#.+\)$/);
    expect(host.querySelector("style, [class], [style]")).toBeNull();
  });

  it("REQ-NAV-02 two purple marks on one page never share an id", () => {
    const host = render(
      <>
        <Logo variant="purple" />
        <Logo variant="purple" />
      </>,
    );
    const ids = [...host.querySelectorAll("[id]")].map((node) => node.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const polygon of host.querySelectorAll("polygon")) {
      const fillId = polygon.getAttribute("fill")?.slice(5, -1);
      const filterId = polygon.getAttribute("filter")?.slice(5, -1);
      expect(ids).toContain(fillId);
      expect(ids).toContain(filterId);
    }
  });
});

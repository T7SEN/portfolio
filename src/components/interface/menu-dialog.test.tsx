import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studies, studyHref, studyNumber } from "@/content";
import { menuCopy } from "@/content/menu";
import { site } from "@/content/site";
import { calmStore } from "@/lib/calm-store";
import { overlayStore } from "@/lib/overlay-store";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import MenuDialog from "./menu-dialog";
import { MENU_ROWS } from "./menu-rows";
import {
  iconPath,
  LEAVE_LIMIT_MS,
  MENU_CLOSE_HOLD_MS,
  PREVIEW,
} from "./menu-sweep-math";

const route = vi.hoisted(() => ({ pathname: "/" as string | null }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
}));

// The real link, with the move's transition types shown as an attribute.
vi.mock("next/link", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/link")>();
  const RealLink = actual.default;
  return {
    ...actual,
    default: (props: React.ComponentProps<typeof RealLink>) => (
      <RealLink {...props} data-types={props.transitionTypes?.join(" ")} />
    ),
  };
});

let host: HTMLDivElement;
let root: Root;
let opener: HTMLButtonElement;

/** Stands in for matchMedia: true answers a fine pointer query. */
function stubPointer(isFine: boolean) {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: media.includes("pointer: fine") ? isFine : false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** Radix gives focus back a task after the dialog leaves. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function render() {
  await act(async () => {
    root.render(<MenuDialog />);
  });
}

async function openMenu() {
  opener.focus();
  await act(async () => {
    overlayStore.open("menu");
  });
}

function dialog() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function rows() {
  return [
    ...document.querySelectorAll<HTMLAnchorElement>('[data-part="menu-row"]'),
  ];
}

function nameOf(element: Element | null | undefined) {
  const labelledBy = element?.getAttribute("aria-labelledby");
  if (labelledBy) return document.getElementById(labelledBy)?.textContent;
  return element?.getAttribute("aria-label") ?? element?.textContent;
}

/** The words a row says, its aria-hidden number and arrow left out. */
function spoken(element: Element) {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => {
    node.remove();
  });
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

let clicks: AbortController;

/**
 * No router here, so the page itself stops the change a link's click asks
 * for, until the test ends: Radix's Close reads a stopped click as handled.
 */
function stopPageChange() {
  document.addEventListener("click", (event) => event.preventDefault(), {
    capture: true,
    signal: clicks.signal,
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  clicks = new AbortController();
  stubPointer(true);
  opener = document.createElement("button");
  opener.textContent = "Menu";
  host = document.createElement("div");
  document.body.append(opener, host);
  root = createRoot(host);
});

afterEach(async () => {
  clicks.abort();
  await act(async () => {
    overlayStore.close();
    root.unmount();
  });
  overlayStore.takeReturnFocus();
  route.pathname = "/";
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("MenuDialog", () => {
  it("REQ-NAV-03 shows nothing until the overlay store opens the menu", async () => {
    await render();
    expect(dialog()).toBeNull();

    await act(async () => {
      overlayStore.open("palette");
    });
    expect(dialog()).toBeNull();
  });

  it("REQ-NAV-03 REQ-A11Y-01 is a dialog named Menu, its project list a nav named Work, the preview an aside named for its project", async () => {
    await render();
    await openMenu();

    expect(nameOf(dialog())).toBe("Menu");
    const work = dialog()?.querySelector('nav[aria-label="Work"]');
    expect(work?.querySelectorAll("ol > li")).toHaveLength(studies.length);
    const preview = dialog()?.querySelector("aside");
    expect(preview?.getAttribute("aria-label")).toBe("Preview: Making-of");
    // The page under it is out of reach while it is open.
    expect(
      host.closest("[aria-hidden]") ?? opener.closest("[aria-hidden]"),
    ).not.toBeNull();
  });

  it("REQ-NAV-03 REQ-CNT-07 lists one row per study in study order, full studies large and short ones muted, with their tags", async () => {
    await render();
    await openMenu();

    expect(rows().map((row) => row.getAttribute("href"))).toEqual(
      studies.map((study) => studyHref(study.slug)),
    );
    const titles: Partial<Record<string, string>> = menuCopy.rowTitles;
    expect(rows().map(spoken)).toEqual(
      studies.map(({ slug, title, kind, tag, listing }) => {
        const name = titles[slug] ?? title;
        return kind === "full"
          ? `${name}, ${tag} ${listing.studyLabel}`
          : `${name}, ${listing.studyLabel}`;
      }),
    );
    expect(rows().slice(0, 1).map(spoken)).toEqual([
      "Making-of, WebGPU Full study",
    ]);
    expect(
      rows().map(
        (row) => row.querySelector('[aria-hidden="true"]')?.textContent,
      ),
    ).toEqual(studies.map((study) => studyNumber(study.slug)));
    // A study in progress ends in violet: study-in-progress.test.tsx, in
    // src/components/study, draws a made-up one.
    for (const [index, study] of studies.entries()) {
      const title = rows()[index]?.children[1]?.className;
      const isShort = study.kind === "short";
      expect(title?.includes("text-[clamp("), study.slug).toBe(!isShort);
      expect(title?.includes("text-muted"), study.slug).toBe(isShort);
      expect(
        rows()[index]?.lastElementChild?.className.includes("text-violet"),
        study.slug,
      ).toBe(isShort && study.inProgress);
    }
  });

  it("REQ-A11Y-06 the tags of a study in progress leave violet for glow in the row in hover or focus, whose raised fill violet is too dark on", async ({
    onTestFinished,
  }) => {
    const spy = vi
      .spyOn(MENU_ROWS.at(-1)!, "inProgress", "get")
      .mockReturnValue(true);
    onTestFinished(() => spy.mockRestore());
    await render();
    await openMenu();

    const [inProgress, other] = [rows().at(-1), rows()[0]].map((link) =>
      link?.lastElementChild?.className.split(" "),
    );
    expect(inProgress).toContain("text-violet");
    expect(inProgress).toContain("group-data-[active=true]:text-glow");
    expect(inProgress).not.toContain("group-data-[active=true]:text-text");
    expect(other).toContain("group-data-[active=true]:text-text");
  });

  it("REQ-NAV-03 REQ-MOT-07 every link in the menu sends the menu's one move type, so the pages animate nothing under it", async () => {
    await render();
    await openMenu();
    expect(rows().map((row) => row.getAttribute("data-types"))).toEqual(
      studies.map(() => "menu"),
    );
    const pages = [
      ...(dialog()?.querySelectorAll<HTMLAnchorElement>(
        'nav[aria-label="Pages"] a[href^="/"], [data-part="menu-privacy"], aside a, a[href="/"]',
      ) ?? []),
    ];
    expect(pages.length).toBeGreaterThan(4);
    for (const link of pages)
      expect(link.getAttribute("data-types")).toBe("menu");
    expect(MENU_ROWS).toHaveLength(studies.length);
  });

  it("REQ-NAV-03 the row in hover or focus turns glow with an arrow, and the preview follows it", async () => {
    await render();
    await openMenu();
    const [first, second, , fourth] = rows();

    expect(first?.dataset.active).toBe("true");
    await act(async () => {
      second?.focus();
    });
    expect(second?.dataset.active).toBe("true");
    expect(first?.dataset.active).toBe("false");
    expect(second?.children[1]?.className).toContain(
      "group-data-[active=true]:text-glow",
    );
    const preview = () => dialog()?.querySelector("aside");
    expect(preview()?.getAttribute("aria-label")).toBe("Preview: Coup Online");
    expect(preview()?.textContent).toContain(MENU_ROWS[1]?.line);
    const read = preview()?.querySelector("a");
    expect(read?.getAttribute("href")).toBe("/work/coup-online");
    expect(read?.getAttribute("aria-label")).toBe(
      "Read the study, Coup Online",
    );
    const shown = [...(preview()?.querySelectorAll("img") ?? [])].find(
      (image) => image.className.includes("opacity-100"),
    );
    expect(shown?.getAttribute("src")).toBe("/still/work-coup-online.webp");
    expect(shown?.getAttribute("alt")).toBe("");

    await act(async () => {
      fourth?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(preview()?.getAttribute("aria-label")).toBe("Preview: t7sen-url");
    // A short study has no shape: its frame shows its badge and stack only.
    expect(
      [...(preview()?.querySelectorAll("img") ?? [])].every((image) =>
        image.className.includes("opacity-0"),
      ),
    ).toBe(true);
    expect(preview()?.textContent).toContain("Short-form");
    // Shown at every width: below 1024 px after the links, as a compact card.
    expect(preview()?.className).not.toContain("hidden");
    expect(preview()?.className).toContain("max-lg:flex");
  });

  it("REQ-NAV-03 REQ-MOT-04 the page links draw the glow line, and the small Privacy link draws it over its underline", async () => {
    await render();
    await openMenu();
    const pages = dialog()?.querySelectorAll('nav[aria-label="Pages"] a') ?? [];
    expect(pages.length).toBeGreaterThan(0);
    for (const link of pages) {
      expect(link.className).toContain("group/link");
      expect(
        link.querySelector('[data-part="link-line"]')?.className,
      ).toContain("group-hover/link:[--line-draw:100%]");
    }
    const privacy = dialog()?.querySelector('[data-part="menu-privacy"]');
    expect(privacy?.className).not.toMatch(/(^|\s)underline(\s|$)/);
    expect(
      privacy?.querySelector('[data-part="link-words"]')?.className,
    ).toContain("[--line-rest:100%]");
  });

  it("REQ-NAV-03 the link row holds Home first, then About, Contact, All work no 3D, v1 archive and GitHub, the last leaving the site", async () => {
    await render();
    await openMenu();
    const pages = dialog()?.querySelector('nav[aria-label="Pages"]');
    const links = [...(pages?.querySelectorAll("a") ?? [])];

    expect(links.map((link) => link.textContent)).toEqual([
      "Home",
      "About",
      "Contact",
      "All work, no 3D",
      "v1 archive",
      "GitHub",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      "/about",
      "/contact",
      "/work",
      "/v1",
      site.github.href,
    ]);
    expect(links.at(-1)?.querySelector("svg path")?.getAttribute("d")).toBe(
      "M7 17 17 7M8 7h9v9",
    );
  });

  it.each([
    ["/work/coup-online", "row"],
    ["/work", "page"],
  ] as const)(
    "REQ-A11Y-02 on %s the current page's link carries aria-current",
    async (pathname, kind) => {
      route.pathname = pathname;
      await render();
      await openMenu();
      const current = [
        ...(dialog()?.querySelectorAll('[aria-current="page"]') ?? []),
      ];
      expect(current).toHaveLength(1);
      expect(current[0]?.getAttribute("href")).toBe(pathname);
      if (kind === "row") {
        // The menu opens on the study on screen.
        expect(document.activeElement).toBe(current[0]);
        // Forced colours take its glow away, so there it is underlined.
        expect(
          current[0]?.querySelectorAll('[class~="forced-colors:underline"]'),
        ).toHaveLength(1);
        expect(
          dialog()?.querySelectorAll(
            '[data-part="menu-row"] [class~="forced-colors:underline"]',
          ),
        ).toHaveLength(1);
        expect(
          dialog()?.querySelector("aside")?.getAttribute("aria-label"),
        ).toBe("Preview: Coup Online");
      }
    },
  );

  it("REQ-NAV-03 REQ-A11Y-02 focus moves to the first row on open and stays inside the dialog", async () => {
    await render();
    await openMenu();
    expect(document.activeElement).toBe(rows()[0]);

    // Focus that lands outside is taken back in.
    await act(async () => {
      opener.focus();
    });
    expect(dialog()?.contains(document.activeElement)).toBe(true);
  });

  it("REQ-NAV-03 Escape closes the menu and focus goes back to the control that opened it", async () => {
    await render();
    await openMenu();

    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(overlayStore.getSnapshot()).toBeNull();
    expect(dialog()).toBeNull();
    await settle();
    expect(document.activeElement).toBe(opener);
  });

  it("REQ-NAV-03 Close ends the menu and gives focus back", async () => {
    await render();
    await openMenu();
    const close = dialog()?.querySelector<HTMLButtonElement>(
      '[data-part="menu-close"]',
    );
    // The cross alone, named Close, where Menu's lines were (D-227).
    expect(close?.textContent).toBe("");
    expect(close?.getAttribute("aria-label")).toBe("Close");
    expect(close?.querySelector("svg path")?.getAttribute("d")).toBe(
      iconPath(1),
    );
    expect(close?.className).toContain("size-11");
    // The menu is laid out as wide as the page under it, so its bar sits on
    // the page's: no scrollbar of its own, and the width the scroll lock
    // took from the page's kept at its end.
    expect(dialog()?.className).toContain("[scrollbar-width:none]");
    expect(dialog()?.className).toContain(
      "pe-[var(--removed-body-scroll-bar-size,0px)]",
    );

    await act(async () => {
      close?.click();
    });
    expect(overlayStore.getSnapshot()).toBeNull();
    await settle();
    expect(document.activeElement).toBe(opener);
  });

  it("REQ-NAV-03 REQ-NAV-04 the menu's Ctrl K opens the palette in its place, which keeps the place to give focus back to", async () => {
    await render();
    await openMenu();
    const palette = dialog()?.querySelector<HTMLButtonElement>(
      '[data-part="palette-button"]',
    );

    await act(async () => {
      palette?.click();
    });
    expect(overlayStore.getSnapshot()).toBe("palette");
    expect(dialog()).toBeNull();
    await settle();
    expect(document.activeElement).not.toBe(opener);

    await act(async () => {
      overlayStore.close();
    });
    expect(overlayStore.takeReturnFocus()).toBe(opener);
  });

  it("REQ-NAV-03 REQ-MOT-07 a link to another page leaves the menu over the move until the page changes; a new tab leaves it open", async () => {
    await render();
    await openMenu();
    const link = (href: string) =>
      dialog()?.querySelector<HTMLAnchorElement>(
        `nav[aria-label="Pages"] a[href="${href}"]`,
      );
    const click = (href: string, init: MouseEventInit = {}) =>
      act(async () => {
        link(href)?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
        );
      });
    stopPageChange();

    await click("/about", { ctrlKey: true });
    expect(overlayStore.getSnapshot()).toBe("menu");
    expect(dialog()?.hasAttribute("data-leaving")).toBe(false);

    // The new page draws under the menu, which closes off it once the
    // path has changed.
    await click("/about");
    expect(overlayStore.getSnapshot()).toBe("menu");
    expect(dialog()?.getAttribute("data-leaving")).toBe("true");
    route.pathname = "/about";
    await render();
    expect(overlayStore.getSnapshot()).toBeNull();
  });

  it("REQ-NAV-03 REQ-MOT-07 a link whose page never comes closes the menu after the time limit", async () => {
    await render();
    await openMenu();
    stopPageChange();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => {
        dialog()
          ?.querySelector('nav[aria-label="Pages"] a[href="/contact"]')
          ?.dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true }),
          );
      });
      expect(overlayStore.getSnapshot()).toBe("menu");
      await act(async () => {
        vi.advanceTimersByTime(LEAVE_LIMIT_MS - 1);
      });
      expect(overlayStore.getSnapshot()).toBe("menu");
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(overlayStore.getSnapshot()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["the page on screen", 'nav[aria-label="Pages"] a[href="/"]'],
    [
      "a page out of the site",
      `nav[aria-label="Pages"] a[href="${site.github.href}"]`,
    ],
  ])("REQ-NAV-03 a link to %s ends the menu at once", async (_, selector) => {
    await render();
    await openMenu();
    stopPageChange();
    await act(async () => {
      dialog()
        ?.querySelector(selector)
        ?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
    });
    expect(overlayStore.getSnapshot()).toBeNull();
  });

  it("REQ-NAV-03 a move to another page ends the menu", async () => {
    await render();
    await openMenu();

    route.pathname = "/about";
    await render();
    expect(overlayStore.getSnapshot()).toBeNull();
  });

  it("REQ-NAV-03 REQ-A11Y-04 holds the Calm mode switch after the page links, and it turns calm on and off", async () => {
    await render();
    await openMenu();
    const calm = dialog()?.querySelector<HTMLButtonElement>('[role="switch"]');
    expect(calm?.textContent).toContain("Calm mode");
    const pages = dialog()?.querySelector(
      `nav[aria-label="${menuCopy.pagesName}"]`,
    );
    expect(
      pages && calm
        ? pages.compareDocumentPosition(calm) & Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    ).toBeTruthy();

    await act(async () => calm?.click());
    expect(calm?.getAttribute("aria-checked")).toBe("true");
    // The page behind hears after the frame that shows the switch.
    await vi.waitFor(() => expect(calmStore.getSnapshot().chosen).toBe(true));
    await act(async () => calm?.click());
    await vi.waitFor(() => expect(calmStore.getSnapshot().chosen).toBe(false));
  });

  it("REQ-NAV-03 REQ-PRIV-07 a small Privacy link sits beside the Calm switch, out of the page links, a 44 px target marked on its own page", async () => {
    await render();
    await openMenu();
    const link = dialog()?.querySelector<HTMLAnchorElement>(
      '[data-part="menu-privacy"]',
    );
    expect(link?.getAttribute("href")).toBe("/privacy");
    expect(link?.textContent).toBe("Privacy");
    expect(link?.className).toContain("text-xs");
    expect(link?.className).toContain("min-h-11");
    expect(link?.getAttribute("aria-current")).toBeNull();
    const pages = dialog()?.querySelector(
      `nav[aria-label="${menuCopy.pagesName}"]`,
    );
    expect(pages?.contains(link ?? null)).toBe(false);
    const calm = dialog()?.querySelector('[role="switch"]');
    expect(calm?.parentElement?.contains(link ?? null)).toBe(true);
  });

  it("REQ-NAV-03 REQ-PRIV-07 on /privacy the menu's Privacy link is marked as the current page", async () => {
    route.pathname = "/privacy";
    await render();
    await openMenu();
    expect(
      dialog()
        ?.querySelector('[data-part="menu-privacy"]')
        ?.getAttribute("aria-current"),
    ).toBe("page");
  });

  it("REQ-NAV-03 shows Esc to close and Ctrl K for commands with a mouse, and neither on touch", async () => {
    await render();
    await openMenu();
    expect(dialog()?.textContent).toContain(menuCopy.closeHint);
    expect(dialog()?.textContent).toContain("Ctrl K for commands");

    await act(async () => {
      overlayStore.close();
    });
    stubPointer(false);
    await openMenu();
    expect(dialog()?.textContent).not.toContain(menuCopy.closeHint);
    expect(dialog()?.textContent).not.toContain("for commands");
  });

  it("REQ-NAV-03 repeats the bar: the home link, Sound, Ctrl K and Close in a nav named Site controls", async () => {
    await render();
    await openMenu();
    const bar = dialog()?.querySelector('nav[aria-label="Site controls"]');
    const names = [...(bar?.querySelectorAll("button") ?? [])].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent,
    );

    expect(
      dialog()?.querySelector('a[href="/"]')?.getAttribute("aria-label"),
    ).toBe("T7SEN, home");
    expect(names).toEqual([
      "Sound off. Sound settings",
      "Open the command palette, Ctrl K",
      "Close",
    ]);
    // The menu covers the field, and Lenis leaves its wheel alone.
    expect(dialog()?.hasAttribute("data-lenis-prevent")).toBe(true);
  });

  it("REQ-MOT-07 the halftone's parts are marked: the bar's four controls, each row with its own rule, the rest in order, and its canvas under them", async () => {
    await render();
    await openMenu();
    const menu = dialog();
    const canvas = menu?.querySelector('canvas[data-part="menu-sweep"]');

    expect(menu?.firstElementChild).toBe(canvas);
    expect(canvas?.hasAttribute("hidden")).toBe(true);
    expect(canvas?.getAttribute("aria-hidden")).toBe("true");
    expect(menu?.querySelectorAll('[data-sweep-part="bar"]')).toHaveLength(4);
    const rowParts = [
      ...(menu?.querySelectorAll('[data-sweep-part="row"]') ?? []),
    ];
    expect(rowParts.map((row) => row.getAttribute("data-slug"))).toEqual(
      studies.map((study) => study.slug),
    );
    for (const row of rowParts) {
      expect(row.tagName).toBe("LI");
      expect(row.querySelector('[data-part="menu-rule"]')).not.toBeNull();
    }
    expect(menu?.querySelector('[data-part="menu-rule-top"]')).not.toBeNull();
    // The list holds its rows alone: the top rule and the light sit beside it.
    const list = menu?.querySelector('nav[aria-label="Work"] ol');
    expect(
      [...(list?.children ?? [])].every((child) => child.tagName === "LI"),
    ).toBe(true);
    // The label, the page links, Calm with Privacy, the preview, the hints.
    expect(menu?.querySelectorAll('[data-sweep-part="part"]')).toHaveLength(5);
  });

  it("REQ-MOT-07 REQ-A11Y-03 with no Web Animations API to draw with, the menu is at rest at once, the light behind its active row", async () => {
    await render();
    await openMenu();
    const band = dialog()?.querySelector<HTMLElement>(
      '[data-part="menu-band"]',
    );

    expect(dialog()?.getAttribute("data-settled")).toBe("true");
    expect(dialog()?.hasAttribute("data-sweep")).toBe(false);
    expect(band?.getAttribute("aria-hidden")).toBe("true");
    expect(band?.style.transform).toBe("translateY(0px)");
    expect(band?.className).toContain(
      "group-data-[settled=true]/menu:opacity-100",
    );
    expect(band?.className).toContain("bg-raised/80");
    // Calm moves it without the glide.
    expect(band?.className).toContain(
      "calm:[transition:opacity_200ms_ease-out]!",
    );
  });

  it("REQ-MOT-07 REQ-A11Y-03 a closing menu holds as long as the halftone's way back, and calm fades it instead", async () => {
    await render();
    await openMenu();
    const backdrop = dialog()?.previousElementSibling as HTMLElement | null;

    expect(MENU_CLOSE_HOLD_MS).toBe(650);
    for (const element of [dialog(), backdrop]) {
      expect(element?.style.getPropertyValue("--menu-hold")).toBe(
        `${MENU_CLOSE_HOLD_MS}ms`,
      );
      expect(element?.className).toContain(
        "data-[state=closed]:[animation:menu-hold_var(--menu-hold)_linear_both]",
      );
      expect(element?.className).toContain(
        "data-[fade-in=true]:data-[state=open]:[animation:menu-fade-in_200ms_ease-out]!",
      );
      expect(element?.className).toContain(
        "calm:data-[state=closed]:[animation:menu-fade-out_150ms_ease-out_both]!",
      );
      expect(element?.className).toContain("data-[sweep]:bg-transparent");
      expect(element?.className).toContain("data-[instant=true]:animate-none!");
    }
  });

  it("REQ-MOT-07 REQ-NAV-04 an open menu gives way to the palette at once", async () => {
    await render();
    await openMenu();
    expect(dialog()?.hasAttribute("data-instant")).toBe(false);
    const states: Array<string | null> = [];
    const menu = dialog();
    const watch = new MutationObserver(() => {
      states.push(menu?.getAttribute("data-instant") ?? null);
    });
    watch.observe(menu as Node, {
      attributes: true,
      attributeFilter: ["data-instant"],
    });
    await act(async () => {
      overlayStore.open("palette");
    });
    expect(states).toContain("true");
    watch.disconnect();
  });

  it("REQ-MOT-07 REQ-A11Y-04 a menu opened in calm fades in; Calm pressed inside an open one never starts that fade", async () => {
    await render();
    await openMenu();
    expect(dialog()?.hasAttribute("data-fade-in")).toBe(false);
    await act(async () => {
      calmStore.setChosen(true);
    });
    expect(dialog()?.hasAttribute("data-fade-in")).toBe(false);
    await act(async () => overlayStore.close());
    await settle();
    await openMenu();
    expect(dialog()?.getAttribute("data-fade-in")).toBe("true");
    await act(async () => {
      calmStore.setChosen(false);
    });
  });

  it("REQ-MOT-07 the row in hover or focus nudges its title on and slides its arrow in, mirrored right to left, and calm keeps them still", async () => {
    await render();
    await openMenu();
    const title = rows()[0]?.children[1];
    const arrow = title?.querySelector("svg");

    expect(title?.className).toContain(
      "group-data-[active=true]:translate-x-2",
    );
    expect(title?.className).toContain(
      "rtl:group-data-[active=true]:-translate-x-2",
    );
    expect(arrow?.getAttribute("class")).toContain("-translate-x-1.5");
    expect(arrow?.getAttribute("class")).toContain(
      "group-data-[active=true]:translate-x-0",
    );
    for (const element of [title, arrow]) {
      expect(element?.getAttribute("class")).toContain("calm:translate-none!");
      expect(element?.getAttribute("class")).toContain(
        "motion-reduce:translate-none!",
      );
    }
  });

  it("REQ-MOT-07 the preview's words go, then the new row's come in, and the new shape settles", async () => {
    type Played = {
      element: Element;
      frames: Keyframe[];
      options: KeyframeAnimationOptions;
      resolve: () => void;
    };
    const played: Played[] = [];
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value(
        this: Element,
        frames: Keyframe[],
        options: KeyframeAnimationOptions,
      ) {
        let resolve = () => {};
        const finished = new Promise<void>((done) => {
          resolve = done;
        });
        played.push({ element: this, frames, options, resolve });
        return { finished, cancel: () => {} };
      },
    });
    Object.defineProperty(Element.prototype, "getAnimations", {
      configurable: true,
      value: () => [],
    });
    try {
      await render();
      await openMenu();
      const preview = () => dialog()?.querySelector("aside");

      await act(async () => {
        rows()[1]?.focus();
      });
      expect(preview()?.getAttribute("aria-label")).toBe(
        "Preview: Coup Online",
      );
      // The words still say Making-of while they go.
      expect(preview()?.textContent).toContain(MENU_ROWS[0]?.line);
      const going = played.find((entry) => entry.frames.at(-1)?.opacity === 0);
      expect(going?.options.duration).toBe(PREVIEW.outMs);
      const still = played.find((entry) => entry.element.tagName === "IMG");
      expect(still?.element.getAttribute("data-slug")).toBe("coup-online");
      expect(still?.options.duration).toBe(PREVIEW.settleMs);

      await act(async () => {
        for (const entry of played) entry.resolve();
        await new Promise((done) => setTimeout(done, 0));
      });
      expect(preview()?.textContent).toContain(MENU_ROWS[1]?.line);
      const coming = played.find(
        (entry) =>
          entry.frames[0]?.opacity === 0 &&
          entry.element.parentElement === preview(),
      );
      expect(coming?.options.duration).toBe(PREVIEW.inMs);
    } finally {
      Reflect.deleteProperty(Element.prototype, "animate");
      Reflect.deleteProperty(Element.prototype, "getAnimations");
    }
  });

  it("REQ-I18N-01 uses no physical left or right utility", async () => {
    await render();
    await openMenu();
    const classes = [...(dialog()?.querySelectorAll("[class]") ?? []), dialog()]
      .map((node) => node?.getAttribute("class") ?? "")
      .join(" ");
    expect(findPhysicalClasses(classes)).toEqual([]);
  });
});

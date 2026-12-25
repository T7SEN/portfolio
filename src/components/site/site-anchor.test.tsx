import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tierStore } from "@/lib/tier-store";

import { NavTypesOverride, SiteAnchor } from "./site-anchor";
import { HomeLink, SiteHeader } from "./site-header";
import { arrowFor, isOnSite } from "./site-href";

const fakes = vi.hoisted(() => {
  let calm = { calm: false, system: false, chosen: false };
  const listeners = new Set<() => void>();
  return {
    route: { pathname: "/work" as string | null },
    calm: {
      get: () => calm,
      set(next: boolean) {
        calm = { calm: next, system: false, chosen: next };
        for (const listener of [...listeners]) listener();
      },
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => fakes.route.pathname,
}));

// next/link keeps its transition types to itself; this stand in writes them
// on the anchor, so the tests can read what each link would send.
vi.mock("next/link", () => ({
  default: ({
    transitionTypes,
    onNavigate,
    ...rest
  }: { transitionTypes?: string[]; onNavigate?: () => void } & Record<
    string,
    unknown
  >) => (
    <a
      data-types={transitionTypes?.join(" ")}
      onClick={() => onNavigate?.()}
      {...rest}
    />
  ),
}));

vi.mock("@/lib/calm-store", () => ({
  calmStore: {
    subscribe: fakes.calm.subscribe,
    getSnapshot: fakes.calm.get,
    getServerSnapshot: () => ({ calm: false, system: false, chosen: false }),
  },
}));

function render(element: ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

let host: HTMLDivElement;
let root: Root;

async function mount(element: ReactElement) {
  await act(async () => {
    root.render(element);
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fakes.route.pathname = "/work";
  fakes.calm.set(false);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  tierStore.reset();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("SiteAnchor", () => {
  it("REQ-MOT-01 a link to another page carries the move's direction", () => {
    const links = render(
      <>
        <SiteAnchor href="/about">About</SiteAnchor>
        <SiteAnchor href="/">Home</SiteAnchor>
        <SiteAnchor href="/work">Work</SiteAnchor>
      </>,
    ).querySelectorAll("a");

    expect(links[0]?.dataset.types).toBe("nav-forward");
    expect(links[1]?.dataset.types).toBe("nav-back");
    // The page on screen: no move, no type.
    expect(links[2]?.dataset.types).toBe("");
  });

  it("REQ-MOT-07 inside the menu's override every page link sends the override's types instead of its own", () => {
    fakes.route.pathname = "/";
    const links = render(
      <NavTypesOverride types={["menu"]}>
        <SiteAnchor href="/about">About</SiteAnchor>
        <SiteAnchor href="/work/coup-online">Coup Online</SiteAnchor>
        <HomeLink egg={false} />
      </NavTypesOverride>,
    ).querySelectorAll("a");

    expect([...links].map((link) => link.dataset.types)).toEqual([
      "menu",
      "menu",
      "menu",
    ]);
  });

  it("REQ-MOT-01 REQ-ENG-01 fragments and other sites stay plain anchors, with no types and no router", () => {
    const host = render(
      <>
        <SiteAnchor href="#work">Skip</SiteAnchor>
        <SiteAnchor href="https://github.com/T7SEN">GitHub</SiteAnchor>
      </>,
    );
    for (const link of host.querySelectorAll("a")) {
      expect(link.hasAttribute("data-types")).toBe(false);
    }
    expect(isOnSite("#work")).toBe(true);
    expect(isOnSite("//example.com")).toBe(false);
    expect(arrowFor("/work")).toBe("forward");
    expect(arrowFor("https://github.com/T7SEN")).toBe("out");
  });

  it("REQ-MOT-02 a study link from /work opens with its morph type, and leaving a study closes it", () => {
    expect(
      render(<SiteAnchor href="/work/coup-online">Read</SiteAnchor>)
        .querySelector("a")
        ?.getAttribute("data-types"),
    ).toBe("nav-forward open-coup-online");

    fakes.route.pathname = "/work/coup-online";
    expect(
      render(<SiteAnchor href="/work">Work</SiteAnchor>)
        .querySelector("a")
        ?.getAttribute("data-types"),
    ).toBe("nav-back close-coup-online");
  });

  it("REQ-MOT-02 on the home page a study link morphs until the field has drawn, then re-forms, and calm sends the direction alone", async () => {
    fakes.route.pathname = "/";
    await mount(<SiteAnchor href="/work/archelab">Read</SiteAnchor>);
    const types = () => host.querySelector("a")?.getAttribute("data-types");
    expect(types()).toBe("nav-forward open-archelab");

    await act(async () => {
      tierStore.apply({ type: "tierChosen", tier: 2, reason: "probe-pass" });
    });
    // Chosen is not drawn: nothing is on screen to re-form yet.
    expect(types()).toBe("nav-forward open-archelab");

    await act(async () => {
      tierStore.apply({ type: "ready", tier: 2, particles: 250_000 });
    });
    expect(types()).toBe("nav-forward reform-archelab");

    await act(async () => {
      fakes.calm.set(true);
    });
    expect(types()).toBe("nav-forward");
  });
});

describe("The bar during a move", () => {
  it("REQ-MOT-01 the brand link carries the move home, and closes a study it leaves", () => {
    fakes.route.pathname = "/work/making-of";
    const home = render(<HomeLink />).querySelector('a[href="/"]');
    expect(home?.getAttribute("data-types")).toBe("nav-back close-making-of");

    fakes.route.pathname = "/";
    expect(
      render(<HomeLink />)
        .querySelector('a[href="/"]')
        ?.getAttribute("data-types"),
    ).toBe("");
  });

  it("REQ-MOT-01 the bar is named for the move only while some of it is on screen, and lets go on unmount", async () => {
    let report: ((entries: { isIntersecting: boolean }[]) => void) | null =
      null;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(
          callback: (entries: { isIntersecting: boolean }[]) => void,
        ) {
          report = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    await mount(<SiteHeader />);
    const bar = host.querySelector("header");
    // Named only while a move runs (globals.css), never by a class.
    expect(bar?.getAttribute("data-part")).toBe("site-bar");
    expect(bar?.className ?? "").not.toContain("view-transition-name");
    expect(bar?.hasAttribute("data-in-view")).toBe(false);

    act(() => report?.([{ isIntersecting: true }]));
    expect(bar?.hasAttribute("data-in-view")).toBe(true);
    act(() => report?.([{ isIntersecting: false }]));
    expect(bar?.hasAttribute("data-in-view")).toBe(false);

    // Two crossings in one report, as a busy page queues them: the newest.
    act(() => report?.([{ isIntersecting: false }, { isIntersecting: true }]));
    expect(bar?.hasAttribute("data-in-view")).toBe(true);
    act(() => report?.([{ isIntersecting: true }, { isIntersecting: false }]));
    expect(bar?.hasAttribute("data-in-view")).toBe(false);

    act(() => report?.([{ isIntersecting: true }]));
    await act(async () => {
      root.render(<></>);
    });
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});

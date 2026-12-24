import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TurnstileApi, TurnstileOptions } from "./load-turnstile";
import {
  FLEXIBLE_MIN_PX,
  NEAR_MARGIN,
  TurnstileWidget,
} from "./turnstile-widget";

// The script's loader as the widget sees it: the test decides when the
// script is ready, or that it never came.
const loader = vi.hoisted(() => {
  type Settle = {
    resolve: (api: unknown) => void;
    reject: (error: Error) => void;
  };
  const leases: (Settle & { release: ReturnType<typeof vi.fn> })[] = [];
  return {
    leases,
    requestTurnstile() {
      let settle: Settle = {
        resolve: () => undefined,
        reject: () => undefined,
      };
      const ready = new Promise((resolve, reject) => {
        settle = { resolve, reject };
      });
      const lease = { ...settle, release: vi.fn() };
      leases.push(lease);
      return { ready, release: lease.release };
    },
  };
});

vi.mock("./load-turnstile", () => ({
  requestTurnstile: loader.requestTurnstile,
}));

function fakeApi() {
  const rendered: { container: HTMLElement; options: TurnstileOptions }[] = [];
  const api = {
    render: vi.fn((container: HTMLElement, options: TurnstileOptions) => {
      rendered.push({ container, options });
      return `widget-${rendered.length}`;
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  } satisfies TurnstileApi;
  return { api, rendered };
}

let host: HTMLDivElement;
let root: Root;
let boxWidth = 0;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  loader.leases.length = 0;
  boxWidth = 0;
  // jsdom lays nothing out, so the box's width is the test's to say.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => boxWidth,
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

type Handlers = {
  onToken: ReturnType<typeof vi.fn<(token: string | null) => void>>;
  onBlocked: ReturnType<typeof vi.fn<(isEmpty: boolean) => void>>;
};

function mount(resets = 0, handlers?: Handlers): Handlers {
  const used = handlers ?? { onToken: vi.fn(), onBlocked: vi.fn() };
  act(() => {
    root.render(
      <TurnstileWidget
        siteKey="site-key-stand-in"
        resets={resets}
        onToken={used.onToken}
        onBlocked={used.onBlocked}
      />,
    );
  });
  return used;
}

async function scriptArrives(api: TurnstileApi) {
  await act(async () => {
    loader.leases.at(-1)?.resolve(api);
  });
}

describe("TurnstileWidget", () => {
  it("REQ-PERF-03 S3 the box keeps the chosen size's room from the static HTML: compact under 300 px, flexible from it", () => {
    const markup = document.createElement("div");
    markup.innerHTML = renderToStaticMarkup(
      <TurnstileWidget
        siteKey="site-key-stand-in"
        resets={0}
        onToken={() => undefined}
        onBlocked={() => undefined}
      />,
    );
    const box = markup.querySelector("[data-turnstile]");

    expect(FLEXIBLE_MIN_PX).toBe(300);
    expect(box?.parentElement?.className.split(" ")).toContain("@container");
    expect(box?.className.split(" ")).toEqual(
      expect.arrayContaining([
        "h-[140px]",
        "w-[150px]",
        "@min-[300px]:h-[65px]",
        "@min-[300px]:w-full",
      ]),
    );
  });

  it.each([
    [299, "compact"],
    [300, "flexible"],
    [520, "flexible"],
  ] as const)(
    "REQ-FORM-02 S3 a box %i px wide renders the %s widget, dark, with the site key",
    async (width, size) => {
      boxWidth = width;
      const { api, rendered } = fakeApi();
      mount();
      await scriptArrives(api);

      expect(api.render).toHaveBeenCalledTimes(1);
      expect(rendered[0]?.container).toBe(
        host.querySelector("[data-turnstile]"),
      );
      expect(rendered[0]?.options).toMatchObject({
        sitekey: "site-key-stand-in",
        theme: "dark",
        size,
        "response-field": false,
      });
      expect(
        host.querySelector("[data-turnstile]")?.getAttribute("data-size"),
      ).toBe(size);
    },
  );

  it("REQ-FORM-02 M7 hands over the token, and clears it when it expires or the challenge times out", async () => {
    const { api, rendered } = fakeApi();
    const { onToken, onBlocked } = mount();
    await scriptArrives(api);
    const options = rendered[0]?.options;

    options?.callback("fresh-token");
    expect(onToken).toHaveBeenLastCalledWith("fresh-token");
    options?.["expired-callback"]();
    expect(onToken).toHaveBeenLastCalledWith(null);
    options?.callback("second-token");
    options?.["timeout-callback"]();
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it("REQ-FORM-02 M7 starts again after each server answer, since a token is single use, and not before one", async () => {
    const { api } = fakeApi();
    const handlers = mount(0);
    await scriptArrives(api);
    expect(api.reset).not.toHaveBeenCalled();

    mount(0, handlers);
    expect(api.reset).not.toHaveBeenCalled();
    mount(1, handlers);
    expect(api.reset).toHaveBeenCalledTimes(1);
    expect(api.reset).toHaveBeenLastCalledWith("widget-1");
    mount(2, handlers);
    expect(api.reset).toHaveBeenCalledTimes(2);
    // The same widget, never a second one.
    expect(api.render).toHaveBeenCalledTimes(1);
  });

  it("REQ-FORM-04 M7 a script that never loads is the blocked state", async () => {
    const { onToken, onBlocked } = mount();
    await act(async () => {
      loader.leases.at(-1)?.reject(new Error("blocked"));
    });

    // Nothing of the widget's is in its box, so the form may use the room.
    expect(onBlocked).toHaveBeenCalledExactlyOnceWith(true);
    expect(onToken).not.toHaveBeenCalled();
  });

  it("REQ-FORM-04 M7 the widget's own error, a browser it does not support and a render that fails are the blocked state", async () => {
    const { api, rendered } = fakeApi();
    const { onBlocked } = mount();
    await scriptArrives(api);

    rendered[0]?.container.append(document.createElement("iframe"));
    // True tells the script the page has dealt with the error.
    expect(rendered[0]?.options["error-callback"]("110200")).toBe(true);
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(onBlocked).toHaveBeenLastCalledWith(false);
    rendered[0]?.options["unsupported-callback"]();
    expect(onBlocked).toHaveBeenCalledTimes(2);

    act(() => root.unmount());
    root = createRoot(host);
    const failing = fakeApi();
    failing.api.render.mockImplementation(() => {
      throw new Error("Invalid site key");
    });
    const second = mount();
    await scriptArrives(failing.api);
    expect(second.onBlocked).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("REQ-FORM-02 S3 unmounting removes the widget and gives the script's lease back", async () => {
    const { api } = fakeApi();
    mount();
    await scriptArrives(api);

    act(() => root.unmount());
    expect(api.remove).toHaveBeenCalledTimes(1);
    expect(api.remove).toHaveBeenCalledWith("widget-1");
    expect(loader.leases[0]?.release).toHaveBeenCalledTimes(1);
    root = createRoot(host);
  });

  it("REQ-PERF-01 the script is asked for only once the box comes within a screen of view, and never if it goes first (D-199)", () => {
    const observers: {
      callback: IntersectionObserverCallback;
      options?: IntersectionObserverInit;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        disconnect = vi.fn();
        constructor(
          callback: IntersectionObserverCallback,
          options?: IntersectionObserverInit,
        ) {
          observers.push({ callback, options, disconnect: this.disconnect });
        }
        observe() {}
      },
    );
    const near = (isIntersecting: boolean) =>
      act(() =>
        observers[0]?.callback(
          [{ isIntersecting } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        ),
      );
    try {
      mount();
      expect(observers[0]?.options?.rootMargin).toBe(NEAR_MARGIN);
      expect(loader.leases).toHaveLength(0);
      near(false);
      expect(loader.leases).toHaveLength(0);
      near(true);
      expect(loader.leases).toHaveLength(1);
      expect(observers[0]?.disconnect).toHaveBeenCalled();
      near(true);
      expect(loader.leases).toHaveLength(1);
      act(() => root.unmount());
      root = createRoot(host);

      observers.length = 0;
      loader.leases.length = 0;
      mount();
      act(() => root.unmount());
      root = createRoot(host);
      expect(loader.leases).toHaveLength(0);
      expect(observers[0]?.disconnect).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("REQ-FORM-02 S3 a script that arrives after the widget has gone renders nothing", async () => {
    const { api } = fakeApi();
    const { onBlocked } = mount();
    act(() => root.unmount());
    await scriptArrives(api);

    expect(api.render).not.toHaveBeenCalled();
    expect(onBlocked).not.toHaveBeenCalled();
    expect(loader.leases[0]?.release).toHaveBeenCalledTimes(1);
    root = createRoot(host);
  });
});

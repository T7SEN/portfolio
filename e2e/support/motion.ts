import { expect, type BrowserContext, type Page } from "@playwright/test";

// The page moves of P6.5 (REQ-MOT-01, REQ-MOT-02), seen from the test side.
// React's ViewTransition calls document.startViewTransition for every move
// between pages; recordMoves wraps that call before any page script runs and
// keeps, for each move, its transition types, the view transition names on
// both sides, how the move's pictures moved on every frame, and whether the
// browser ran it to its end. Nothing in the production code knows of it.

/** One element that holds a view transition name. */
export type NameUse = { name: string; what: string };

/** Every value a pseudo-element of the move showed, once each, frame by frame. */
export type PseudoSample = {
  translate: string[];
  transform: string[];
  scale: string[];
  filter: string[];
  opacity: string[];
  width: string[];
  height: string[];
  animation: string[];
  display: string[];
};

export type MoveAnimation = {
  pseudo: string;
  name: string;
  duration: number;
  delay: number;
};

export type MoveRecord = {
  from: string;
  /** The path once React's update ran, or null while it runs. */
  to: string | null;
  types: string[];
  oldNames: NameUse[];
  oldDuplicates: string[];
  newNames: NameUse[] | null;
  newDuplicates: string[] | null;
  ready: "resolved" | "rejected" | null;
  finished: "resolved" | "rejected" | null;
  error: string | null;
  /** The move's animations, read when its pseudo-elements were made. */
  animations: MoveAnimation[];
  /** The translate of each sliding picture at that moment, its first frame. */
  slideStart: { pseudo: string; translate: string }[];
  samples: Record<string, PseudoSample>;
  frames: number;
};

type MotionLog = {
  moves: MoveRecord[];
  /** The paths whose page data the router has been sent whole. */
  fetched: string[];
  scan: () => { uses: NameUse[]; duplicates: string[] };
};

export type MotionWindow = Window & { __motion?: MotionLog };

/** The longest a move may take to start and end, under the gate's load. */
export const MOVE_MS = 15_000;

/**
 * Records every view transition the page starts, from before any page
 * script runs. Call before page.goto; a context covers every page in it.
 */
export async function recordMoves(
  target: Page | BrowserContext,
): Promise<void> {
  await target.addInitScript(() => {
    const win = window as unknown as MotionWindow;
    if (win.__motion !== undefined) return;
    const describe = (element: Element) => {
      const id = element.id === "" ? "" : `#${element.id}`;
      const part = element.getAttribute("data-part");
      return `${element.tagName.toLowerCase()}${id}${part === null ? "" : `[data-part=${part}]`}`;
    };
    // A name counts where the browser would capture it: on an element with
    // a box. One name twice among those aborts the move.
    const scan = () => {
      const uses: NameUse[] = [];
      const elements = [
        document.documentElement,
        ...Array.from(document.querySelectorAll("body *")),
      ];
      for (const element of elements) {
        const name = getComputedStyle(element).getPropertyValue(
          "view-transition-name",
        );
        if (name === "" || name === "none") continue;
        if (
          element !== document.documentElement &&
          !element.checkVisibility()
        ) {
          continue;
        }
        uses.push({ name, what: describe(element) });
      }
      const counts = new Map<string, number>();
      for (const { name } of uses) {
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      const duplicates = [...counts]
        .filter(([, count]) => count > 1)
        .map(([name, count]) => `${name} x${count}`);
      return { uses, duplicates };
    };
    const log: MotionLog = { moves: [], fetched: [], scan };
    Object.defineProperty(window, "__motion", { value: log });
    // Every page the router fetches whole: its own part of a prefetch, or a
    // plain fetch at a press.
    const pageFetch = window.fetch;
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const part = request.headers.get("next-router-segment-prefetch");
      const response = await pageFetch(input, init);
      const isPage =
        url.origin === location.origin &&
        url.searchParams.has("_rsc") &&
        (part === null
          ? !request.headers.has("next-router-prefetch")
          : part.endsWith("/__PAGE__"));
      if (isPage && response.ok) {
        void response
          .clone()
          .arrayBuffer()
          .then(() => log.fetched.push(url.pathname))
          .catch(() => undefined);
      }
      return response;
    };

    const proto = Document.prototype as Document & {
      startViewTransition?: (arg?: unknown) => ViewTransition;
    };
    const original = proto.startViewTransition;
    if (typeof original !== "function") return;

    const PARTS = ["group", "image-pair", "old", "new"];
    const KEEP = 40;
    const add = (list: string[], value: string) => {
      if (!list.includes(value) && list.length < KEEP) list.push(value);
    };

    proto.startViewTransition = function (this: Document, arg?: unknown) {
      const options =
        typeof arg === "object" && arg !== null
          ? (arg as { update?: () => unknown; types?: Iterable<string> })
          : null;
      const update =
        typeof arg === "function"
          ? (arg as () => unknown)
          : (options?.update ?? null);
      const move: MoveRecord = {
        from: location.pathname,
        to: null,
        types: options?.types === undefined ? [] : [...options.types],
        oldNames: [],
        oldDuplicates: [],
        newNames: null,
        newDuplicates: null,
        ready: null,
        finished: null,
        error: null,
        animations: [],
        slideStart: [],
        samples: {},
        frames: 0,
      };
      log.moves.push(move);

      const wrapped = async () => {
        try {
          if (update !== null) await update();
        } finally {
          const after = scan();
          move.newNames = after.uses;
          move.newDuplicates = after.duplicates;
          move.to = location.pathname;
        }
      };
      const transition = original.call(
        this,
        options === null ? wrapped : { ...options, update: wrapped },
      );
      // Read once the move has begun, so a name given only while one runs
      // (:active-view-transition) counts; the old page is taken later.
      const before = scan();
      move.oldNames = before.uses;
      move.oldDuplicates = before.duplicates;

      const root = document.documentElement;
      transition.ready.then(
        () => {
          move.ready = "resolved";
          move.animations = document
            .getAnimations()
            .flatMap((animation): MoveAnimation[] => {
              const effect = animation.effect;
              if (!(effect instanceof KeyframeEffect)) return [];
              const pseudo = effect.pseudoElement ?? "";
              if (!pseudo.startsWith("::view-transition")) return [];
              const timing = effect.getTiming();
              return [
                {
                  pseudo,
                  name:
                    animation instanceof CSSAnimation
                      ? animation.animationName
                      : "",
                  duration: Number(timing.duration) || 0,
                  delay: timing.delay ?? 0,
                },
              ];
            });
          move.slideStart = move.animations
            .filter((animation) => animation.name === "vt-slide")
            .map(({ pseudo }) => ({
              pseudo,
              translate: getComputedStyle(root, pseudo).translate,
            }));
          const names = new Set([
            "root",
            ...move.oldNames.map(({ name }) => name),
            ...(move.newNames ?? []).map(({ name }) => name),
          ]);
          const pseudos = [...names].flatMap((name) =>
            PARTS.map((part) => `::view-transition-${part}(${name})`),
          );
          const sample = () => {
            for (const pseudo of pseudos) {
              const style = getComputedStyle(root, pseudo);
              const record = (move.samples[pseudo] ??= {
                translate: [],
                transform: [],
                scale: [],
                filter: [],
                opacity: [],
                width: [],
                height: [],
                animation: [],
                display: [],
              });
              add(record.translate, style.translate);
              add(record.transform, style.transform);
              add(record.scale, style.scale);
              add(record.filter, style.filter);
              add(record.opacity, style.opacity);
              add(record.width, style.width);
              add(record.height, style.height);
              add(record.animation, style.animationName);
              add(record.display, style.display);
            }
            move.frames += 1;
          };
          sample();
          const tick = () => {
            if (move.finished !== null) return;
            sample();
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        },
        (error: unknown) => {
          move.ready = "rejected";
          move.error =
            error instanceof Error
              ? `${error.name}: ${error.message}`
              : String(error);
        },
      );
      transition.finished.then(
        () => {
          move.finished = "resolved";
        },
        (error: unknown) => {
          move.finished = "rejected";
          move.error ??=
            error instanceof Error
              ? `${error.name}: ${error.message}`
              : String(error);
        },
      );
      return transition;
    };
  });
}

/**
 * Runs the action that starts a move to path, waits for the address and for
 * every view transition begun since to end, and returns those moves. A move
 * that starts no view transition fails here, by name.
 */
export async function moveBy(
  page: Page,
  act: () => Promise<void>,
  path: string,
): Promise<MoveRecord[]> {
  const start = await page.evaluate(
    () => (window as MotionWindow).__motion?.moves.length ?? -1,
  );
  if (start < 0) {
    throw new Error("moveBy: call recordMoves before page.goto");
  }
  await act();
  await page.waitForURL((url) => url.pathname === path, { timeout: MOVE_MS });
  await expect
    .poll(
      () =>
        page.evaluate((from) => {
          const moves = (window as MotionWindow).__motion?.moves.slice(from);
          if (moves === undefined || moves.length === 0) return "none";
          return moves.every((move) => move.finished !== null)
            ? "ended"
            : "running";
        }, start),
      {
        message: `a view transition carried the move to ${path} and ended`,
        timeout: MOVE_MS,
      },
    )
    .toBe("ended");
  return page.evaluate(
    (from) => (window as MotionWindow).__motion?.moves.slice(from) ?? [],
    start,
  );
}

/** How long a press waits for the router to fetch the page a link leads to. */
export const FETCH_WAIT_MS = 5_000;

/**
 * Waits until the router has the page at path in hand (its prefetch, made
 * once the link is near the screen), as it has by the time a reader who
 * scrolled to a link presses it: a press that lands sooner changes the page
 * with no view transition (D-223). Next prefetches a page in parts, its
 * route's outline (/_tree) first and the page itself (/__PAGE__) after, so
 * only the page's own part counts (recordMoves notes it). Gives up quietly
 * after FETCH_WAIT_MS.
 */
export async function routerHasFetched(
  page: Page,
  path: string,
): Promise<boolean> {
  try {
    await page.waitForFunction(
      (target) =>
        (window as MotionWindow).__motion?.fetched.includes(target) ?? false,
      path,
      { timeout: FETCH_WAIT_MS },
    );
  } catch {
    return false;
  }
  // The router reads the answer on its own turn, after this one.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  return true;
}

/** The view transition names on the page now, and any held twice. */
export async function namesNow(
  page: Page,
): Promise<{ uses: NameUse[]; duplicates: string[] }> {
  const scanned = await page.evaluate(
    () => (window as MotionWindow).__motion?.scan() ?? null,
  );
  if (scanned === null) {
    throw new Error("namesNow: call recordMoves before page.goto");
  }
  return scanned;
}

/** The first number of a computed translate ("60px", "-12.5px 0px"), or 0 for none. */
export function translateX(value: string): number {
  if (value === "none") return 0;
  const first = Number.parseFloat(value);
  return Number.isFinite(first) ? first : 0;
}

/** A computed transform that moves nothing. */
export function isStill(transform: string): boolean {
  return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)";
}

export type Shift = { value: number; sources: string[] };

/**
 * Starts recording layout shifts from now (not the load's own), as Chrome
 * reports them, each with the elements it moved.
 */
export async function watchShifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as Window & { __shifts?: Shift[] };
    target.__shifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value: number;
          sources?: { node?: Node | null }[];
        };
        target.__shifts?.push({
          value: shift.value,
          sources: (shift.sources ?? []).map(({ node }) => {
            if (!(node instanceof Element)) return node?.nodeName ?? "?";
            const id = node.id === "" ? "" : `#${node.id}`;
            return `${node.tagName.toLowerCase()}${id}`;
          }),
        });
      }
    }).observe({ type: "layout-shift", buffered: false });
  });
}

export function readShifts(page: Page): Promise<Shift[]> {
  return page.evaluate(
    () => (window as Window & { __shifts?: Shift[] }).__shifts ?? [],
  );
}

/**
 * Scrolls the page to its foot in steps, as a reader would, then waits for
 * what the last steps set going to end.
 */
export async function scrollThrough(
  page: Page,
  { step = 320, pauseMs = 120, settleMs = 1_500 } = {},
): Promise<void> {
  await page.evaluate(
    async ({ by, pause }) => {
      for (;;) {
        const before = window.scrollY;
        window.scrollTo({ top: before + by, behavior: "instant" });
        await new Promise((resolve) => window.setTimeout(resolve, pause));
        if (window.scrollY <= before) break;
      }
    },
    { by: step, pause: pauseMs },
  );
  await page.waitForTimeout(settleMs);
}

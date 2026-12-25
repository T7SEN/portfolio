const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
// Remembered for the visit (REQ-A11Y-04): the tab's session
// storage, which no server ever reads.
const STORAGE_KEY = "portfolio:calm";

/**
 * The attribute CSS reads calm from: present on the html element while calm
 * is on, from the OS or the toggle (globals.css has the calm variant).
 */
export const CALM_ATTRIBUTE = "data-calm";

export type CalmSnapshot = {
  /** What every motion decision reads: system or chosen. */
  calm: boolean;
  /** The OS asks for reduced motion (REQ-A11Y-03). */
  system: boolean;
  /** The visitor turned calm mode on with the toggle (REQ-A11Y-04). */
  chosen: boolean;
};

export type CalmStore = {
  getSnapshot(): CalmSnapshot;
  getServerSnapshot(): CalmSnapshot;
  subscribe(listener: () => void): () => void;
  /**
   * The choice, heard by everything at once. It can only add calm: while the
   * system asks for reduced motion, calm stays on whatever the choice says.
   * The switches use press below; tests set the choice with this.
   */
  setChosen(on: boolean): void;
  /**
   * The toggle under a visitor's finger. The switches show the choice in the
   * very next frame, and everything else that reads calm changes together
   * right after that frame has painted: the page's own work for calm (the
   * making-of folds up, the whole page is styled again) is far too long to
   * hold the press's paint for (REQ-PERF-02). The choice is remembered at
   * once.
   */
  press(on: boolean): void;
  /** What a switch shows: the choice just pressed, else the snapshot. */
  getShown(): CalmSnapshot;
  subscribeShown(listener: () => void): () => void;
  /**
   * Writes calm onto the element as data-calm, for CSS, and keeps it current
   * while held. The returned function lets go; when the last holder of an
   * element lets go, the attribute goes with it. The server renders without
   * it, as the server snapshot allows motion.
   */
  mirror(element: Element): () => void;
};

// How long a press waits for a frame that does not come: a tab hidden just
// after the press draws none.
export const FRAME_LIMIT_MS = 300;

// What the static HTML assumes before any script runs: motion allowed,
// because CSS already honours the OS setting by itself (globals.css).
const INITIAL: CalmSnapshot = Object.freeze({
  calm: false,
  system: false,
  chosen: false,
});

function readChosen(storage: Storage | null): boolean {
  try {
    return storage?.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

function writeChosen(storage: Storage | null, on: boolean) {
  try {
    if (on) storage?.setItem(STORAGE_KEY, "on");
    else storage?.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
}

function sessionStorageOf(win: Window): Storage | null {
  try {
    return win.sessionStorage;
  } catch {
    return null;
  }
}

function isEqual(a: CalmSnapshot, b: CalmSnapshot): boolean {
  return a.calm === b.calm && a.system === b.system && a.chosen === b.chosen;
}

// Runs a task once the next frame has painted: a frame's callbacks run just
// before its paint, and a timer they set just after it. With no frame to
// wait for (a hidden tab), at once.
function afterPaint(win: Window | undefined, task: () => void) {
  if (win?.requestAnimationFrame === undefined || win.document?.hidden) {
    task();
    return;
  }
  let isDone = false;
  const once = () => {
    if (isDone) return;
    isDone = true;
    win.clearTimeout(limit);
    task();
  };
  const limit = win.setTimeout(once, FRAME_LIMIT_MS);
  win.requestAnimationFrame(() => win.setTimeout(once, 0));
}

// A plain store with no React import, read through useSyncExternalStore like
// the tier store. The media query is watched only while someone listens.
export function createCalmStore(
  win: Window | undefined = typeof window === "undefined" ? undefined : window,
): CalmStore {
  const query = win?.matchMedia?.(REDUCED_MOTION) ?? null;
  const storage = win === undefined ? null : sessionStorageOf(win);
  const listeners = new Set<() => void>();
  const switches = new Set<() => void>();
  let snapshot: CalmSnapshot | null = null;
  // The choice the switches show while the rest of the page has yet to hear.
  let pressed: CalmSnapshot | null = null;

  function compute(chosen: boolean): CalmSnapshot {
    const system = query?.matches ?? false;
    return { calm: system || chosen, system, chosen };
  }

  function current(): CalmSnapshot {
    snapshot ??= win === undefined ? INITIAL : compute(readChosen(storage));
    return snapshot;
  }

  const getShown = () => pressed ?? current();

  const tell = (heard: Set<() => void>) => {
    for (const listener of [...heard]) listener();
  };

  function update(next: CalmSnapshot) {
    const previous = current();
    const shown = getShown();
    pressed = null;
    const isSame = isEqual(previous, next);
    if (!isSame) snapshot = next;
    if (!isEqual(shown, next)) tell(switches);
    if (!isSame) tell(listeners);
  }

  const onSystemChange = () => update(compute(getShown().chosen));

  const subscribeTo = (heard: Set<() => void>) => (listener: () => void) => {
    if (listeners.size + switches.size === 0) {
      query?.addEventListener("change", onSystemChange);
      // The setting may have changed while nobody listened.
      onSystemChange();
    }
    heard.add(listener);
    return () => {
      heard.delete(listener);
      if (listeners.size + switches.size === 0) {
        query?.removeEventListener("change", onSystemChange);
      }
    };
  };
  const subscribe = subscribeTo(listeners);

  // Through update, so a change of the OS setting in between is not lost and
  // a choice already settled another way is left alone.
  const settle = () => {
    if (pressed !== null) update(compute(pressed.chosen));
  };

  // Each mirrored element with how many holders it has. Two islands may hold
  // the html element at once; the first to let go must not take it away.
  const mirrors = new Map<Element, number>();
  let stopMirroring: (() => void) | null = null;

  function paintMirrors() {
    const { calm } = current();
    for (const element of mirrors.keys()) {
      if (calm) element.setAttribute(CALM_ATTRIBUTE, "");
      else element.removeAttribute(CALM_ATTRIBUTE);
    }
  }

  return {
    getSnapshot: current,
    getServerSnapshot: () => INITIAL,
    subscribe,
    getShown,
    subscribeShown: subscribeTo(switches),

    setChosen(on) {
      writeChosen(storage, on);
      update(compute(on));
    },

    press(on) {
      writeChosen(storage, on);
      const isWaiting = pressed !== null;
      pressed = compute(on);
      tell(switches);
      // A second press before the first has gone through only changes what
      // goes through.
      if (!isWaiting) afterPaint(win, settle);
    },

    mirror(element) {
      mirrors.set(element, (mirrors.get(element) ?? 0) + 1);
      stopMirroring ??= subscribe(paintMirrors);
      paintMirrors();
      let isHeld = true;
      return () => {
        if (!isHeld) return;
        isHeld = false;
        const holders = (mirrors.get(element) ?? 1) - 1;
        if (holders > 0) {
          mirrors.set(element, holders);
          return;
        }
        mirrors.delete(element);
        element.removeAttribute(CALM_ATTRIBUTE);
        if (mirrors.size === 0) {
          stopMirroring?.();
          stopMirroring = null;
        }
      };
    },
  };
}

export const calmStore = createCalmStore();

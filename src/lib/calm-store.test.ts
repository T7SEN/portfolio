import { describe, expect, it, vi } from "vitest";

import { CALM_ATTRIBUTE, createCalmStore, FRAME_LIMIT_MS } from "./calm-store";

const KEY = "portfolio:calm";

function memoryStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
  };
  return { data, storage };
}

/** A window with only what the store reads: matchMedia and sessionStorage. */
function fakeWindow({
  system = false,
  stored,
}: { system?: boolean; stored?: string } = {}) {
  const listeners = new Set<() => void>();
  const query = {
    matches: system,
    addEventListener: vi.fn((_type: string, listener: () => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: () => void) => {
      listeners.delete(listener);
    }),
  };
  const matchMedia = vi.fn(() => query);
  const { data, storage } = memoryStorage();
  if (stored !== undefined) data.set(KEY, stored);
  const win = { matchMedia, sessionStorage: storage } as unknown as Window;

  return {
    win,
    query,
    matchMedia,
    listeners,
    data,
    storage,
    /** The OS setting changes and the query reports it. */
    setSystem(next: boolean) {
      query.matches = next;
      listeners.forEach((listener) => listener());
    },
  };
}

describe("calm store", () => {
  it("REQ-A11Y-03 reads the OS setting from the reduced motion query", () => {
    const device = fakeWindow({ system: true });
    const store = createCalmStore(device.win);

    expect(device.matchMedia).toHaveBeenCalledWith(
      "(prefers-reduced-motion: reduce)",
    );
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: true,
      chosen: false,
    });
  });

  it("REQ-A11Y-04 the toggle turns calm on and off when the OS asks for nothing", () => {
    const store = createCalmStore(fakeWindow().win);
    expect(store.getSnapshot()).toEqual({
      calm: false,
      system: false,
      chosen: false,
    });

    store.setChosen(true);
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: false,
      chosen: true,
    });

    store.setChosen(false);
    expect(store.getSnapshot()).toEqual({
      calm: false,
      system: false,
      chosen: false,
    });
  });

  it("REQ-A11Y-03 the toggle cannot clear calm while the OS asks for reduced motion", () => {
    const store = createCalmStore(fakeWindow({ system: true }).win);

    store.setChosen(true);
    store.setChosen(false);
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: true,
      chosen: false,
    });
  });

  it("REQ-A11Y-04 the choice is kept in session storage for the visit", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);

    store.setChosen(true);
    expect(device.data.get(KEY)).toBe("on");
    // A reload builds a new store over the same tab's storage.
    expect(createCalmStore(device.win).getSnapshot()).toEqual({
      calm: true,
      system: false,
      chosen: true,
    });

    store.setChosen(false);
    expect(device.data.has(KEY)).toBe(false);
    expect(createCalmStore(device.win).getSnapshot().calm).toBe(false);
  });

  it.each(["off", "true", "", "ON"])(
    "REQ-A11Y-04 a stored value of %j does not count as chosen",
    (stored) => {
      const store = createCalmStore(fakeWindow({ stored }).win);
      expect(store.getSnapshot().chosen).toBe(false);
    },
  );

  it("REQ-A11Y-04 storage that cannot be reached leaves the toggle working until the page reloads", () => {
    const device = fakeWindow();
    Object.defineProperty(device.win, "sessionStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
    const store = createCalmStore(device.win);

    expect(store.getSnapshot().chosen).toBe(false);
    store.setChosen(true);
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: false,
      chosen: true,
    });
  });

  it("REQ-A11Y-04 storage whose reads and writes throw leaves the toggle working too", () => {
    const device = fakeWindow();
    const fail = () => {
      throw new DOMException("Quota", "QuotaExceededError");
    };
    device.storage.getItem.mockImplementation(fail);
    device.storage.setItem.mockImplementation(fail);
    device.storage.removeItem.mockImplementation(fail);
    const store = createCalmStore(device.win);

    expect(store.getSnapshot().chosen).toBe(false);
    expect(() => store.setChosen(true)).not.toThrow();
    expect(store.getSnapshot().calm).toBe(true);
    expect(() => store.setChosen(false)).not.toThrow();
    expect(store.getSnapshot().calm).toBe(false);
  });

  it("REQ-A11Y-03 follows a live change of the OS setting and tells every listener", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    const first = vi.fn();
    const second = vi.fn();
    store.subscribe(first);
    store.subscribe(second);

    device.setSystem(true);
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: true,
      chosen: false,
    });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    device.setSystem(false);
    expect(store.getSnapshot().calm).toBe(false);
    expect(first).toHaveBeenCalledTimes(2);
  });

  it("REQ-A11Y-03 an OS change keeps the visitor's own choice", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    store.subscribe(() => undefined);
    store.setChosen(true);

    device.setSystem(true);
    device.setSystem(false);
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: false,
      chosen: true,
    });
  });

  it("REQ-A11Y-03 watches the query only while someone listens, and catches a change made meanwhile", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    expect(device.query.addEventListener).not.toHaveBeenCalled();

    const stopFirst = store.subscribe(() => undefined);
    const stopSecond = store.subscribe(() => undefined);
    expect(device.query.addEventListener).toHaveBeenCalledTimes(1);

    stopFirst();
    expect(device.listeners.size).toBe(1);
    stopSecond();
    expect(device.listeners.size).toBe(0);
    expect(device.query.removeEventListener).toHaveBeenCalledTimes(1);

    // The OS setting changes while nobody listens.
    device.query.matches = true;
    store.subscribe(() => undefined);
    expect(store.getSnapshot().system).toBe(true);
  });

  it("REQ-A11Y-04 a listener that unsubscribes stops hearing changes", () => {
    const store = createCalmStore(fakeWindow().win);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.setChosen(true);
    expect(listener).not.toHaveBeenCalled();
  });

  it("REQ-A11Y-04 snapshots stay the same object until something changes", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    const listener = vi.fn();
    store.subscribe(listener);
    const first = store.getSnapshot();

    expect(store.getSnapshot()).toBe(first);
    store.setChosen(false);
    device.setSystem(false);
    expect(store.getSnapshot()).toBe(first);
    expect(listener).not.toHaveBeenCalled();

    store.setChosen(true);
    const second = store.getSnapshot();
    expect(second).not.toBe(first);
    expect(store.getSnapshot()).toBe(second);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("REQ-A11Y-03 the OS turning on while the toggle is on still tells listeners, because system changed", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    const listener = vi.fn();
    store.subscribe(listener);
    store.setChosen(true);
    listener.mockClear();

    device.setSystem(true);
    expect(store.getSnapshot()).toEqual({
      calm: true,
      system: true,
      chosen: true,
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("REQ-CNT-01 the server snapshot allows motion, is one frozen object and ignores the device", () => {
    const store = createCalmStore(
      fakeWindow({ system: true, stored: "on" }).win,
    );
    const server = store.getServerSnapshot();

    expect(server).toEqual({ calm: false, system: false, chosen: false });
    expect(store.getServerSnapshot()).toBe(server);
    expect(Object.isFrozen(server)).toBe(true);
    expect(store.getSnapshot().calm).toBe(true);
  });

  it("REQ-A11Y-04 the mirror writes data-calm on its element while calm is on, and keeps it current", () => {
    const store = createCalmStore(fakeWindow().win);
    const element = document.createElement("div");

    store.mirror(element);
    expect(CALM_ATTRIBUTE).toBe("data-calm");
    expect(element.hasAttribute("data-calm")).toBe(false);

    store.setChosen(true);
    expect(element.getAttribute("data-calm")).toBe("");
    store.setChosen(false);
    expect(element.hasAttribute("data-calm")).toBe(false);
  });

  it("REQ-A11Y-03 the OS setting reaches the mirror, from its first moment and live", () => {
    const device = fakeWindow({ system: true });
    const store = createCalmStore(device.win);
    const element = document.createElement("div");

    store.mirror(element);
    expect(element.getAttribute("data-calm")).toBe("");
    device.setSystem(false);
    expect(element.hasAttribute("data-calm")).toBe(false);
    device.setSystem(true);
    expect(element.getAttribute("data-calm")).toBe("");
  });

  it("REQ-A11Y-04 letting go removes the attribute, but only once the last holder lets go", () => {
    const store = createCalmStore(fakeWindow({ stored: "on" }).win);
    const element = document.createElement("div");

    const first = store.mirror(element);
    const second = store.mirror(element);
    expect(element.getAttribute("data-calm")).toBe("");

    first();
    // A second call from the same holder changes nothing.
    first();
    expect(element.getAttribute("data-calm")).toBe("");
    second();
    expect(element.hasAttribute("data-calm")).toBe(false);

    store.setChosen(false);
    store.setChosen(true);
    expect(element.hasAttribute("data-calm")).toBe(false);
  });

  it("REQ-A11Y-03 with no mirror and no listener left, the store stops watching the OS setting", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    const release = store.mirror(document.createElement("div"));
    expect(device.query.addEventListener).toHaveBeenCalledTimes(1);

    release();
    expect(device.listeners.size).toBe(0);
    expect(device.query.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it("REQ-A11Y-03 a window without matchMedia counts as no OS request", () => {
    const { storage } = memoryStorage();
    const store = createCalmStore({
      sessionStorage: storage,
    } as unknown as Window);

    expect(store.getSnapshot()).toEqual({
      calm: false,
      system: false,
      chosen: false,
    });
    expect(() => store.subscribe(() => undefined)).not.toThrow();
  });

  /** The fake window with frames and timers the test runs by hand. */
  function framedWindow({ hidden = false }: { hidden?: boolean } = {}) {
    const device = fakeWindow();
    const frames: (() => void)[] = [];
    const timers = new Map<number, { run: () => void; ms: number }>();
    let lastTimer = 0;
    Object.assign(device.win, {
      document: { hidden },
      requestAnimationFrame: (run: () => void) => frames.push(run),
      setTimeout: (run: () => void, ms: number) => {
        lastTimer += 1;
        timers.set(lastTimer, { run, ms });
        return lastTimer;
      },
      clearTimeout: (id: number) => timers.delete(id),
    });
    return {
      ...device,
      /** The frame's callbacks, before its paint. */
      drawFrame: () => frames.splice(0).forEach((run) => run()),
      /** What runs once ms have gone by: 0 is right after the paint. */
      runTimers(ms: number) {
        for (const [id, timer] of [...timers]) {
          if (timer.ms > ms || !timers.delete(id)) continue;
          timer.run();
        }
      },
      waiting: () => frames.length + timers.size,
    };
  }

  it("REQ-PERF-02 REQ-A11Y-04 a press shows on the switches at once, and every other reader hears together, after that frame has painted", () => {
    const device = framedWindow();
    const store = createCalmStore(device.win);
    const element = document.createElement("div");
    const heard: string[] = [];
    store.mirror(element);
    store.subscribeShown(() => heard.push(`switch ${store.getShown().calm}`));
    store.subscribe(() => heard.push(`page ${store.getSnapshot().calm}`));

    store.press(true);
    expect(heard).toEqual(["switch true"]);
    expect(device.data.get(KEY)).toBe("on");
    expect(store.getSnapshot().calm).toBe(false);
    device.drawFrame();
    expect(heard).toEqual(["switch true"]);
    expect(element.hasAttribute(CALM_ATTRIBUTE)).toBe(false);

    device.runTimers(0);
    expect(heard).toEqual(["switch true", "page true"]);
    expect(store.getSnapshot()).toEqual(store.getShown());
    expect(element.hasAttribute(CALM_ATTRIBUTE)).toBe(true);
    expect(device.waiting()).toBe(0);
  });

  it("REQ-A11Y-04 a press in a hidden tab, and one whose tab hides before the frame, still reach every reader", () => {
    const hidden = createCalmStore(framedWindow({ hidden: true }).win);
    hidden.press(true);
    expect(hidden.getSnapshot().calm).toBe(true);

    const device = framedWindow();
    const store = createCalmStore(device.win);
    const listener = vi.fn();
    store.subscribe(listener);
    store.press(true);
    device.runTimers(FRAME_LIMIT_MS);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().calm).toBe(true);
    // The frame that comes later changes nothing more.
    device.drawFrame();
    device.runTimers(0);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("REQ-A11Y-04 pressed twice before the frame, the page never hears of the first press", () => {
    const device = framedWindow();
    const store = createCalmStore(device.win);
    const shown = vi.fn();
    const listener = vi.fn();
    store.subscribeShown(shown);
    store.subscribe(listener);

    store.press(true);
    store.press(false);
    expect(shown).toHaveBeenCalledTimes(2);
    expect(device.data.has(KEY)).toBe(false);
    device.drawFrame();
    device.runTimers(0);
    expect(listener).not.toHaveBeenCalled();
    expect(store.getShown().calm).toBe(false);
  });

  it("REQ-A11Y-03 REQ-A11Y-04 the OS setting arriving between a press and its frame keeps both, for every reader at once", () => {
    const device = framedWindow();
    const store = createCalmStore(device.win);
    const listener = vi.fn();
    store.subscribe(listener);

    store.press(true);
    device.setSystem(true);
    const both = { calm: true, system: true, chosen: true };
    expect(store.getSnapshot()).toEqual(both);
    expect(store.getShown()).toEqual(both);
    device.drawFrame();
    device.runTimers(0);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("REQ-A11Y-03 the switches watch the OS setting too, with no other reader about", () => {
    const device = fakeWindow();
    const store = createCalmStore(device.win);
    const listener = vi.fn();
    const stop = store.subscribeShown(listener);

    device.setSystem(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getShown().calm).toBe(true);
    stop();
    expect(device.listeners.size).toBe(0);
  });
});

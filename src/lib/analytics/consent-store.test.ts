import { describe, expect, it, vi } from "vitest";

import {
  ANALYTICS_STORAGE_KEY,
  CARD_STORAGE_KEY,
  createConsentStore,
} from "./consent-store";

const ON = { analytics: "on", reason: null, cardSeen: false };
const ON_SEEN = { analytics: "on", reason: null, cardSeen: true };
const CHOSEN = { analytics: "off", reason: "chosen", cardSeen: true };
const DNT = { analytics: "off", reason: "dnt", cardSeen: true };
const NO_STORAGE = { analytics: "off", reason: "storage", cardSeen: true };

function memoryStorage(data = new Map<string, string>()) {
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

type Signals = {
  doNotTrack?: unknown;
  msDoNotTrack?: unknown;
  globalPrivacyControl?: unknown;
  windowDoNotTrack?: unknown;
};

/**
 * A window with only what the store reads: localStorage, navigator and the
 * storage event. Tabs of one browser share the data map.
 */
function fakeWindow({
  data = new Map<string, string>(),
  signals = {},
}: { data?: Map<string, string>; signals?: Signals } = {}) {
  const handlers = new Set<(event: StorageEvent) => void>();
  const { storage } = memoryStorage(data);
  const { windowDoNotTrack, ...navigator } = signals;
  const win = {
    localStorage: storage,
    navigator,
    doNotTrack: windowDoNotTrack,
    addEventListener: vi.fn(
      (_type: string, handler: (event: StorageEvent) => void) => {
        handlers.add(handler);
      },
    ),
    removeEventListener: vi.fn(
      (_type: string, handler: (event: StorageEvent) => void) => {
        handlers.delete(handler);
      },
    ),
  };

  return {
    win: win as unknown as Window,
    raw: win,
    data,
    storage,
    handlers,
    /** Another tab wrote to the shared storage and the browser reports it. */
    storageEvent(key: string | null) {
      for (const handler of [...handlers]) {
        handler({ key } as StorageEvent);
      }
    },
  };
}

describe("consent store", () => {
  it("REQ-PRIV-01 analytics are on for a first visit, with the card still to show", () => {
    const store = createConsentStore(fakeWindow().win);

    expect(store.getSnapshot()).toEqual(ON);
  });

  it("REQ-PRIV-01 opting out turns analytics off at once and tells every listener", () => {
    const store = createConsentStore(fakeWindow().win);
    const first = vi.fn();
    const second = vi.fn();
    store.subscribe(first);
    store.subscribe(second);

    store.optOut();

    expect(store.getSnapshot()).toEqual(CHOSEN);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("REQ-PRIV-01 the opt-out is remembered on later visits under the site's own key", () => {
    const tab = fakeWindow();
    createConsentStore(tab.win).optOut();

    expect(tab.data.get(ANALYTICS_STORAGE_KEY)).toBe("off");
    expect(ANALYTICS_STORAGE_KEY).toBe("portfolio:analytics");
    // A later visit builds a new store over the same browser's storage.
    expect(
      createConsentStore(fakeWindow({ data: tab.data }).win).getSnapshot(),
    ).toEqual(CHOSEN);
  });

  it("REQ-PRIV-06 opting back in turns analytics on and removes the stored opt-out", () => {
    const tab = fakeWindow();
    const store = createConsentStore(tab.win);
    const listener = vi.fn();
    store.subscribe(listener);
    store.optOut();

    store.optIn();

    expect(store.getSnapshot()).toEqual(ON_SEEN);
    expect(tab.data.has(ANALYTICS_STORAGE_KEY)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it.each(["on", "OFF", "", "0", "false"])(
    "REQ-PRIV-01 a stored value of %j is not an opt-out",
    (stored) => {
      const data = new Map([[ANALYTICS_STORAGE_KEY, stored]]);
      const store = createConsentStore(fakeWindow({ data }).win);

      expect(store.getSnapshot().analytics).toBe("on");
    },
  );

  it("REQ-PRIV-01 closing the card keeps analytics on and is remembered under its own key", () => {
    const tab = fakeWindow();
    const store = createConsentStore(tab.win);

    store.dismissCard();

    expect(store.getSnapshot()).toEqual(ON_SEEN);
    expect(tab.data.get(CARD_STORAGE_KEY)).toBe("seen");
    expect(CARD_STORAGE_KEY).toBe("portfolio:analytics-card");
    expect(tab.data.has(ANALYTICS_STORAGE_KEY)).toBe(false);
    expect(
      createConsentStore(fakeWindow({ data: tab.data }).win).getSnapshot(),
    ).toEqual(ON_SEEN);
  });

  it("REQ-PRIV-06 an opt-out and an opt-in each count as an answer to the card", () => {
    const out = fakeWindow();
    createConsentStore(out.win).optOut();
    expect(out.data.get(CARD_STORAGE_KEY)).toBe("seen");

    const back = fakeWindow();
    createConsentStore(back.win).optIn();
    expect(back.data.get(CARD_STORAGE_KEY)).toBe("seen");
  });

  describe("another tab", () => {
    it("REQ-PRIV-01 a storage event carries another tab's opt-out to this one", () => {
      const data = new Map<string, string>();
      const here = fakeWindow({ data });
      const there = fakeWindow({ data });
      const store = createConsentStore(here.win);
      const listener = vi.fn();
      store.subscribe(listener);
      expect(store.getSnapshot()).toEqual(ON);

      createConsentStore(there.win).optOut();
      here.storageEvent(ANALYTICS_STORAGE_KEY);

      expect(store.getSnapshot()).toEqual(CHOSEN);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("REQ-PRIV-06 a storage event carries another tab's opt-in too", () => {
      const data = new Map<string, string>();
      const here = fakeWindow({ data });
      const there = fakeWindow({ data });
      const store = createConsentStore(here.win);
      store.subscribe(() => undefined);
      store.optOut();

      createConsentStore(there.win).optIn();
      here.storageEvent(ANALYTICS_STORAGE_KEY);

      expect(store.getSnapshot()).toEqual(ON_SEEN);
    });

    it("REQ-PRIV-01 the card closed in another tab closes here", () => {
      const data = new Map<string, string>();
      const here = fakeWindow({ data });
      const store = createConsentStore(here.win);
      store.subscribe(() => undefined);

      createConsentStore(fakeWindow({ data }).win).dismissCard();
      here.storageEvent(CARD_STORAGE_KEY);

      expect(store.getSnapshot()).toEqual(ON_SEEN);
    });

    it("REQ-PRIV-01 storage cleared elsewhere (a null key) is read again", () => {
      const tab = fakeWindow();
      const store = createConsentStore(tab.win);
      store.subscribe(() => undefined);
      store.optOut();

      tab.data.clear();
      tab.storageEvent(null);

      // The card was answered here, so it stays closed on this page.
      expect(store.getSnapshot()).toEqual(ON_SEEN);
    });

    it("REQ-PRIV-01 a storage event for any other key changes nothing and wakes nobody", () => {
      const tab = fakeWindow();
      const store = createConsentStore(tab.win);
      const listener = vi.fn();
      store.subscribe(listener);
      const before = store.getSnapshot();

      tab.data.set(ANALYTICS_STORAGE_KEY, "off");
      tab.storageEvent("portfolio:calm");

      expect(store.getSnapshot()).toBe(before);
      expect(listener).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-01 listens for other tabs only while someone listens, and catches a change made meanwhile", () => {
      const tab = fakeWindow();
      const store = createConsentStore(tab.win);
      expect(tab.raw.addEventListener).not.toHaveBeenCalled();

      const stopFirst = store.subscribe(() => undefined);
      const stopSecond = store.subscribe(() => undefined);
      expect(tab.raw.addEventListener).toHaveBeenCalledTimes(1);
      expect(tab.raw.addEventListener).toHaveBeenCalledWith(
        "storage",
        expect.any(Function),
      );

      stopFirst();
      expect(tab.handlers.size).toBe(1);
      stopSecond();
      expect(tab.handlers.size).toBe(0);
      expect(tab.raw.removeEventListener).toHaveBeenCalledTimes(1);

      // Another tab opts out while nobody listens here.
      tab.data.set(ANALYTICS_STORAGE_KEY, "off");
      store.subscribe(() => undefined);
      expect(store.getSnapshot().analytics).toBe("off");
    });
  });

  describe("Do Not Track", () => {
    it.each<[string, Signals]>([
      ["navigator.doNotTrack of 1", { doNotTrack: "1" }],
      ["navigator.doNotTrack of yes", { doNotTrack: "yes" }],
      ["the old msDoNotTrack", { msDoNotTrack: "1" }],
      ["the old window.doNotTrack", { windowDoNotTrack: "1" }],
      ["Global Privacy Control", { globalPrivacyControl: true }],
    ])(
      "REQ-PRIV-01 Do Not Track: %s is honoured as an opt-out, with no card",
      (_name, signals) => {
        const store = createConsentStore(fakeWindow({ signals }).win);

        expect(store.getSnapshot()).toEqual(DNT);
      },
    );

    it.each<[string, Signals]>([
      ["0", { doNotTrack: "0" }],
      ["unspecified", { doNotTrack: "unspecified" }],
      ["null", { doNotTrack: null }],
      ["a false Global Privacy Control", { globalPrivacyControl: false }],
    ])(
      "REQ-PRIV-01 Do Not Track: a signal of %s is not a request",
      (_name, signals) => {
        const store = createConsentStore(fakeWindow({ signals }).win);

        expect(store.getSnapshot()).toEqual(ON);
      },
    );

    it("REQ-PRIV-06 Do Not Track: opting in is refused, and nothing is written", () => {
      const tab = fakeWindow({ signals: { doNotTrack: "1" } });
      const store = createConsentStore(tab.win);
      const listener = vi.fn();
      store.subscribe(listener);

      store.optIn();

      expect(store.getSnapshot()).toEqual(DNT);
      expect(listener).not.toHaveBeenCalled();
      expect(tab.data.size).toBe(0);
    });

    it("REQ-PRIV-01 Do Not Track: the signal outranks a stored choice, which is kept for when the signal goes", () => {
      const data = new Map([[ANALYTICS_STORAGE_KEY, "off"]]);
      const store = createConsentStore(
        fakeWindow({ data, signals: { doNotTrack: "1" } }).win,
      );

      expect(store.getSnapshot()).toEqual(DNT);
      expect(data.get(ANALYTICS_STORAGE_KEY)).toBe("off");
    });

    it("REQ-PRIV-01 Do Not Track: a navigator that cannot be read counts as no signal", () => {
      const tab = fakeWindow();
      Object.defineProperty(tab.win, "navigator", {
        get() {
          throw new Error("blocked");
        },
      });

      expect(createConsentStore(tab.win).getSnapshot()).toEqual(ON);
    });
  });

  describe("storage unavailable", () => {
    function blocked() {
      const tab = fakeWindow();
      Object.defineProperty(tab.win, "localStorage", {
        get() {
          throw new DOMException("Blocked", "SecurityError");
        },
      });
      return tab;
    }

    it("REQ-PRIV-01 storage unavailable: storage that cannot be reached means analytics never load", () => {
      expect(createConsentStore(blocked().win).getSnapshot()).toEqual(
        NO_STORAGE,
      );
    });

    it("REQ-PRIV-01 storage unavailable: a missing localStorage means the same", () => {
      const tab = fakeWindow();
      Object.defineProperty(tab.win, "localStorage", { value: null });

      expect(createConsentStore(tab.win).getSnapshot()).toEqual(NO_STORAGE);
    });

    it("REQ-PRIV-01 storage unavailable: storage that refuses writes cannot remember an opt-out, so analytics never load", () => {
      const tab = fakeWindow();
      tab.storage.setItem.mockImplementation(() => {
        throw new DOMException("Quota", "QuotaExceededError");
      });

      expect(createConsentStore(tab.win).getSnapshot()).toEqual(NO_STORAGE);
    });

    it("REQ-PRIV-01 storage unavailable: storage whose reads throw means the same", () => {
      const tab = fakeWindow();
      tab.storage.getItem.mockImplementation(() => {
        throw new DOMException("Blocked", "SecurityError");
      });

      expect(createConsentStore(tab.win).getSnapshot()).toEqual(NO_STORAGE);
    });

    it("REQ-PRIV-06 storage unavailable: opting in is refused and no call throws", () => {
      const store = createConsentStore(blocked().win);
      const listener = vi.fn();
      store.subscribe(listener);

      expect(() => {
        store.optIn();
        store.optOut();
        store.dismissCard();
      }).not.toThrow();
      expect(store.getSnapshot()).toEqual(NO_STORAGE);
      expect(listener).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-01 storage unavailable: an opt-out whose write fails still turns analytics off, and opting in is then refused", () => {
      const tab = fakeWindow();
      const store = createConsentStore(tab.win);
      expect(store.getSnapshot()).toEqual(ON);
      // Storage passed the first check and fails from here on.
      tab.storage.setItem.mockImplementation(() => {
        throw new DOMException("Quota", "QuotaExceededError");
      });

      store.optOut();
      expect(store.getSnapshot()).toEqual(NO_STORAGE);

      store.optIn();
      expect(store.getSnapshot()).toEqual(NO_STORAGE);
    });

    it("REQ-PRIV-01 storage with room for the opt-out and not for the card's flag keeps the opt-out: analytics stay off here and after a reload", () => {
      const tab = fakeWindow();
      const store = createConsentStore(tab.win);
      expect(store.getSnapshot()).toEqual(ON);
      tab.storage.setItem.mockImplementation((key, value) => {
        if (key === CARD_STORAGE_KEY) {
          throw new DOMException("Quota", "QuotaExceededError");
        }
        tab.data.set(key, value);
      });

      store.optOut();
      expect(store.getSnapshot().analytics).toBe("off");

      const reloaded = createConsentStore(fakeWindow({ data: tab.data }).win);
      expect(reloaded.getSnapshot()).toEqual({ ...CHOSEN, cardSeen: false });
    });

    it("REQ-PRIV-01 storage unavailable: the check leaves nothing behind in working storage", () => {
      const tab = fakeWindow();
      createConsentStore(tab.win).getSnapshot();

      expect(tab.data.size).toBe(0);
    });

    it("REQ-PRIV-01 storage unavailable outranks Do Not Track as the reason", () => {
      const tab = blocked();
      (tab.raw.navigator as Signals).doNotTrack = "1";

      expect(createConsentStore(tab.win).getSnapshot()).toEqual(NO_STORAGE);
    });
  });

  it("REQ-PRIV-01 snapshots stay the same object until something changes", () => {
    const store = createConsentStore(fakeWindow().win);
    const listener = vi.fn();
    store.subscribe(listener);
    const first = store.getSnapshot();

    expect(store.getSnapshot()).toBe(first);
    store.optIn();
    const second = store.getSnapshot();
    // The first opt-in answers the card, which is a change.
    expect(second).not.toBe(first);
    store.optIn();
    store.dismissCard();
    expect(store.getSnapshot()).toBe(second);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("REQ-PRIV-01 a listener that unsubscribes stops hearing changes", () => {
    const store = createConsentStore(fakeWindow().win);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.optOut();

    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot().analytics).toBe("off");
  });

  it("REQ-CNT-01 the server snapshot is analytics on with no card, one frozen object, whatever the browser holds", () => {
    const data = new Map([[ANALYTICS_STORAGE_KEY, "off"]]);
    const store = createConsentStore(fakeWindow({ data }).win);
    const server = store.getServerSnapshot();

    expect(server).toEqual({ analytics: "on", reason: null, cardSeen: true });
    expect(store.getServerSnapshot()).toBe(server);
    expect(Object.isFrozen(server)).toBe(true);
    expect(store.getSnapshot().analytics).toBe("off");
  });

  it("REQ-PRIV-01 building the store touches no storage until it is first read", () => {
    const tab = fakeWindow();
    createConsentStore(tab.win);

    expect(tab.storage.getItem).not.toHaveBeenCalled();
    expect(tab.storage.setItem).not.toHaveBeenCalled();
  });
});

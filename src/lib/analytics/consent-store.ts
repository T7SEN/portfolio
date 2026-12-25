// The site's own record of the analytics choice (REQ-PRIV-01, REQ-PRIV-06).
// Analytics run unless the visitor turned them off, so the only value kept
// is the opt-out. It lives in local storage, which no server reads, and
// reaches other open tabs through the storage event.

/** Holds "off" once the visitor has opted out; absent otherwise. */
export const ANALYTICS_STORAGE_KEY = "portfolio:analytics";
/** Holds "seen" once the card has been answered or closed. */
export const CARD_STORAGE_KEY = "portfolio:analytics-card";
// Written and removed once a page load, to learn whether a choice could be
// remembered at all.
const PROBE_KEY = "portfolio:analytics-probe";

export type ConsentReason = null | "chosen" | "dnt" | "storage";

export type ConsentSnapshot = {
  analytics: "on" | "off";
  /**
   * Why analytics are off: the visitor chose it, the browser asks not to be
   * tracked, or storage cannot hold a choice. Null while analytics are on.
   */
  reason: ConsentReason;
  /**
   * True once the card was answered or closed, and wherever it has nothing
   * to offer: under a do not track signal and without storage.
   */
  cardSeen: boolean;
};

export type ConsentStore = {
  getSnapshot(): ConsentSnapshot;
  getServerSnapshot(): ConsentSnapshot;
  subscribe(listener: () => void): () => void;
  /** Turns analytics off, here and in every other open tab. */
  optOut(): void;
  /**
   * Turns analytics back on. Refused under a do not track signal and
   * without storage, where the visitor's choice is not the reason.
   */
  optIn(): void;
  dismissCard(): void;
};

// What the static HTML assumes: analytics on, and no card, so the card is
// never part of the HTML and appears only once the browser's state is read.
const INITIAL: ConsentSnapshot = Object.freeze({
  analytics: "on",
  reason: null,
  cardSeen: true,
});

// The values the analytics library itself reads as a yes when it honours a
// do not track signal (its consent code), so the page and the library
// always agree on whether anything is sent.
const YES = [true, "true", 1, "1", "yes"];

function asksNotToBeTracked(win: Window): boolean {
  try {
    const nav = win.navigator as
      | (Navigator & {
          doNotTrack?: unknown;
          msDoNotTrack?: unknown;
          globalPrivacyControl?: unknown;
        })
      | undefined;
    const signals: unknown[] = [
      nav?.doNotTrack,
      nav?.msDoNotTrack,
      (win as Window & { doNotTrack?: unknown }).doNotTrack,
      nav?.globalPrivacyControl,
    ];
    return signals.some((signal) => YES.includes(signal as never));
  } catch {
    return false;
  }
}

/**
 * Local storage, or null when a choice could not be remembered in it:
 * blocked, missing, or refusing writes. Without it analytics never load
 * (the opt-out could not be kept, so the default must be off).
 */
function usableStorage(win: Window): Storage | null {
  try {
    const storage = win.localStorage;
    if (!storage) return null;
    storage.setItem(PROBE_KEY, "1");
    storage.removeItem(PROBE_KEY);
    return storage;
  } catch {
    return null;
  }
}

// A plain store with no React import, read through useSyncExternalStore like
// the calm store. Other tabs are heard only while someone listens.
export function createConsentStore(
  win: Window | undefined = typeof window === "undefined" ? undefined : window,
): ConsentStore {
  const listeners = new Set<() => void>();
  let snapshot: ConsentSnapshot | null = null;
  let storage: Storage | null = null;
  // A write failed after the probe passed (a full quota, storage turned off
  // mid-visit): from then on this page treats storage as unavailable.
  let storageFailed = false;
  // The card was answered or closed on this page: it stays closed here even
  // if another tab clears the storage.
  let dismissedHere = false;

  function compute(target: Window): ConsentSnapshot {
    if (storage === null || storageFailed) {
      return { analytics: "off", reason: "storage", cardSeen: true };
    }
    let stored: string | null;
    let card: string | null;
    try {
      stored = storage.getItem(ANALYTICS_STORAGE_KEY);
      card = storage.getItem(CARD_STORAGE_KEY);
    } catch {
      storageFailed = true;
      return { analytics: "off", reason: "storage", cardSeen: true };
    }
    if (asksNotToBeTracked(target)) {
      return { analytics: "off", reason: "dnt", cardSeen: true };
    }
    const cardSeen = dismissedHere || card === "seen";
    return stored === "off"
      ? { analytics: "off", reason: "chosen", cardSeen }
      : { analytics: "on", reason: null, cardSeen };
  }

  function current(): ConsentSnapshot {
    if (snapshot !== null) return snapshot;
    if (win === undefined) return INITIAL;
    storage = usableStorage(win);
    snapshot = compute(win);
    return snapshot;
  }

  function refresh() {
    if (win === undefined) return;
    const previous = current();
    const next = compute(win);
    if (
      previous.analytics === next.analytics &&
      previous.reason === next.reason &&
      previous.cardSeen === next.cardSeen
    ) {
      return;
    }
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }

  function write(key: string, value: string | null): boolean {
    if (storage === null || storageFailed) return false;
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      return true;
    } catch {
      storageFailed = true;
      return false;
    }
  }

  // Another tab changed the choice, closed the card or cleared the storage
  // (a null key).
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === ANALYTICS_STORAGE_KEY ||
      event.key === CARD_STORAGE_KEY
    ) {
      refresh();
    }
  };

  return {
    getSnapshot: current,
    getServerSnapshot: () => INITIAL,

    subscribe(listener) {
      if (listeners.size === 0) {
        win?.addEventListener("storage", onStorage);
        // The choice may have changed in another tab while nobody listened.
        refresh();
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          win?.removeEventListener("storage", onStorage);
        }
      };
    },

    optOut() {
      current();
      // Whoever opts out has answered the card. If either write fails the page
      // falls to "storage", which is off as well: an opt-out never leaves
      // analytics running. The opt-out goes first: a failed write stops the
      // ones after it, and this is the one that has to be remembered. It is
      // shorter than the probe, so it fits wherever the probe did.
      dismissedHere = true;
      write(ANALYTICS_STORAGE_KEY, "off");
      write(CARD_STORAGE_KEY, "seen");
      refresh();
    },

    optIn() {
      const { reason } = current();
      if (reason === "dnt" || reason === "storage") return;
      dismissedHere = true;
      write(CARD_STORAGE_KEY, "seen");
      write(ANALYTICS_STORAGE_KEY, null);
      refresh();
    },

    dismissCard() {
      current();
      dismissedHere = true;
      // A write that fails here means an opt-out could not be kept either,
      // so the page falls to "storage" like any other failed write.
      write(CARD_STORAGE_KEY, "seen");
      refresh();
    },
  };
}

export const consentStore = createConsentStore();

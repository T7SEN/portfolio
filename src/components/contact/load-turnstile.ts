import { afterFirstContent } from "@/components/engine/after-first-content";

// Cloudflare Turnstile's script, added once however many forms ask for it,
// only on a page that holds a form and only after first content, so it never
// competes with the page's own first load (REQ-PERF-04). Explicit rendering:
// the script draws nothing until a widget asks.

export const TURNSTILE_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** The longest to wait for the script once it has been added to the page. */
export const TURNSTILE_LOAD_LIMIT_MS = 15_000;

/** flexible: as wide as its box, 300 px at least, 65 px tall. compact: 150 by 140 px. */
export type TurnstileSize = "flexible" | "compact";

export type TurnstileOptions = {
  sitekey: string;
  theme: "dark";
  size: TurnstileSize;
  /** The form sends the token itself, so no hidden input is added. */
  "response-field": false;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
  /** Returning true tells the script the page has dealt with the error. */
  "error-callback": (code?: string) => boolean;
  "unsupported-callback": () => void;
};

export type TurnstileApi = {
  render(
    container: HTMLElement,
    options: TurnstileOptions,
  ): string | null | undefined;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export type TurnstileLease = {
  /** Rejects when the script fails to load or does not within the limit. */
  ready: Promise<TurnstileApi>;
  /** The widget is gone. The last release before the script was added cancels it. */
  release(): void;
};

let users = 0;
let pending: Promise<TurnstileApi> | null = null;
// Set only while the wait for first content runs, before the script exists.
let cancelWait: (() => void) | null = null;

function start(): Promise<TurnstileApi> {
  const loading = new Promise<TurnstileApi>((resolve, reject) => {
    cancelWait = afterFirstContent(() => {
      cancelWait = null;
      if (window.turnstile !== undefined) {
        resolve(window.turnstile);
        return;
      }

      const script = document.createElement("script");
      script.src = TURNSTILE_SRC;
      script.async = true;
      // A failed load is forgotten, so a form mounted later tries again.
      const fail = () => {
        clearTimeout(timer);
        script.remove();
        if (pending === loading) pending = null;
        reject(new Error("The security check's script did not load."));
      };
      const timer = setTimeout(fail, TURNSTILE_LOAD_LIMIT_MS);
      script.addEventListener(
        "load",
        () => {
          clearTimeout(timer);
          if (window.turnstile === undefined) fail();
          else resolve(window.turnstile);
        },
        { once: true },
      );
      script.addEventListener("error", fail, { once: true });
      document.head.append(script);
    });
  });
  // Every widget may have gone by the time a load fails.
  loading.catch(() => undefined);
  return loading;
}

/** Asks for the script on behalf of one widget. Pair it with release(). */
export function requestTurnstile(): TurnstileLease {
  users += 1;
  pending ??= start();
  let isReleased = false;
  return {
    ready: pending,
    release() {
      if (isReleased) return;
      isReleased = true;
      users -= 1;
      if (users === 0 && cancelWait !== null) {
        cancelWait();
        cancelWait = null;
        pending = null;
      }
    },
  };
}

/** Forgets the script's state between tests. */
export function resetTurnstileForTests() {
  users = 0;
  pending = null;
  cancelWait?.();
  cancelWait = null;
}

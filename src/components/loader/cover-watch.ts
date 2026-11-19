import { LOADER_ATTRIBUTE } from "./loader-config";

// The loader's cover is up while the html element says so (loader-cover.tsx
// and its inline script); the loader store holds the steps, not this. Read
// by the analytics card, which never shows over the cover, and by the
// analytics island, which starts nothing while it is up (D-199).

/** Calls the listener whenever the cover's attribute changes. */
export function watchCover(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [LOADER_ATTRIBUTE],
  });
  return () => observer.disconnect();
}

export function isCoverUp(): boolean {
  return document.documentElement.getAttribute(LOADER_ATTRIBUTE) === "up";
}

/**
 * Runs once the cover is not up: at once when none is, else when it lifts.
 * Returns the cancel.
 */
export function whenCoverDown(run: () => void): () => void {
  if (!isCoverUp()) {
    run();
    return () => undefined;
  }
  const stop = watchCover(() => {
    if (isCoverUp()) return;
    stop();
    run();
  });
  return stop;
}

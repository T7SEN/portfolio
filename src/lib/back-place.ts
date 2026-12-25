/**
 * Where each step of this visit's history was left, by the step's key in the
 * Navigation API, which a replaced address keeps.
 */
const places = new Map<string, number>();

/**
 * Takes a browser Back or Forward to the place the step was left at
 * (REQ-NAV-06), on a page whose address can name one of its parts: the home
 * page's chapters, a study's parts, the privacy page's. The part in the
 * address is why it has to: Chromium goes to the part the address names once
 * the page is drawn again, over the place it remembered.
 *
 * A plain link to a part ("#results") makes a step the browser wrote and the
 * router knows nothing of, and the router does nothing on a Back to one: the
 * address changes and the page does not (next/dist/client/components/
 * app-router.js, handlePopState). So each such step is written again as it is
 * made, which has the router put its own state in it.
 *
 * Call it as the page mounts, before the first paint. isHeld says when the
 * page is held at its top (the loader's cover), where no place is kept or
 * gone to. Returns the teardown.
 */
export function startBackPlace(
  win: Window,
  isHeld: () => boolean = () => false,
): () => void {
  const path = win.location.pathname;
  let frame = 0;

  // Undefined in a browser without the Navigation API, where nothing is
  // kept; those go back to the place by themselves.
  const { navigation } = win as { navigation?: Navigation };
  const step = () => navigation?.currentEntry?.key;

  const onScroll = () => {
    if (isHeld()) return;
    // A move away changes the address before the page scrolls to its top.
    const key = step();
    if (key !== undefined && win.location.pathname === path) {
      places.set(key, win.scrollY);
    }
  };
  win.addEventListener("scroll", onScroll, { passive: true });

  let writing = false;
  const onStep = () => {
    if (win.history.state !== null || win.location.pathname !== path) return;
    writing = true;
    win.history.replaceState(null, "", win.location.href);
    writing = false;
  };
  win.addEventListener("hashchange", onStep);
  // A second press on the same part's link changes no part, so no hashchange
  // comes, and Firefox empties the step's state: only the Navigation API says
  // so. Looked at once the browser has finished with the press.
  let later = 0;
  const onEntry = () => {
    if (writing) return;
    win.clearTimeout(later);
    later = win.setTimeout(onStep);
  };
  navigation?.addEventListener("currententrychange", onEntry);

  // A step already seen: the visitor came back to it. Chromium's own scroll
  // comes after this and before the next frame, which puts it right unseen.
  const place = places.get(step() ?? "");
  if (place !== undefined && !isHeld()) {
    const goToPlace = () => win.scrollTo({ top: place, behavior: "instant" });
    goToPlace();
    frame = win.requestAnimationFrame(goToPlace);
  }

  return () => {
    win.removeEventListener("scroll", onScroll);
    win.removeEventListener("hashchange", onStep);
    navigation?.removeEventListener("currententrychange", onEntry);
    win.clearTimeout(later);
    win.cancelAnimationFrame(frame);
  };
}

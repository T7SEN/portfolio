/** Under this much height the palette leaves out its line of hints. */
const SHORT_PX = 320;

/**
 * Keeps the palette above a phone's keyboard. The keyboard covers the page
 * without resizing it, so 100dvh still counts the part behind it; only the
 * visual viewport knows. While the panel is mounted this writes onto it:
 * --keyboard-room, the height the keyboard leaves, and --keyboard-shift, how
 * far the browser has pushed the page up under the keyboard (iOS), which a
 * fixed panel does not follow by itself. Both are taken at the page's own
 * scale: a visitor who pinches in keeps the panel's size and place, and pans
 * over it. A ref callback; the function it returns lets go.
 */
export function watchKeyboardRoom(panel: HTMLElement | null) {
  const viewport = panel?.ownerDocument.defaultView?.visualViewport;
  if (!panel || !viewport) return;

  const fit = () => {
    const { height, offsetTop, scale } = viewport;
    // Rounded up, so a fraction never cuts a pixel with no keyboard about.
    const room = Math.ceil(height * scale);
    const shift = scale > 1 ? 0 : Math.max(0, Math.round(offsetTop));
    panel.style.setProperty("--keyboard-room", `${room}px`);
    panel.style.setProperty("--keyboard-shift", `${shift}px`);
    panel.toggleAttribute("data-short", room < SHORT_PX);
  };

  fit();
  viewport.addEventListener("resize", fit);
  viewport.addEventListener("scroll", fit);
  return () => {
    viewport.removeEventListener("resize", fit);
    viewport.removeEventListener("scroll", fit);
  };
}

/**
 * The moment the contact sky shows, in ms: now, or while calm is on the
 * moment calm began, which it holds (REQ-A11Y-03). One for the whole page,
 * so tier 3's still (tier-sky.tsx) and the constellations' names
 * (home/contact-sky-session.ts) stay on the same stars.
 */
export type SkyMoment = (calm: boolean) => number;

export function createSkyMoment(clock: () => number = Date.now): SkyMoment {
  let heldAt: number | null = null;
  return (calm) => {
    if (!calm) heldAt = null;
    else heldAt ??= clock();
    return heldAt ?? clock();
  };
}

export const skyMoment: SkyMoment = createSkyMoment(() => Date.now());

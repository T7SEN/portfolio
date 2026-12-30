import { PASSES } from "@/engine/story";

// Where the making-of's five strips stand in their frame, as CSS lengths.
// The frame is a size container (pass-viewer.tsx), so 100cqw is its width
// inside any of its descendants: a strip and the picture in it read the same
// lengths, and both move over one transition, so the picture keeps its place
// in the frame while its strip opens over it.

/** A strip's distance from the frame's start edge, and its width. */
export type StripPlace = { at: string; width: string };

/**
 * The strips' shares of the frame while none is open. The first is a little
 * wider and the last wider still: they hold the ends of the mark, which
 * would else be thin.
 */
const SHARES = [1.25, 1, 1, 1, 1.75] as const;

/** A strip beside an open one: a finger's 44 px, or this share when wider. */
const NARROW = "max(44px, 5.5cqw)";

const TOTAL = SHARES.reduce((sum, share) => sum + share, 0);

function percent(share: number): string {
  return `${Number(((share / TOTAL) * 100).toFixed(4))}cqw`;
}

/** Every strip's place, in the frame's order, with this one open, or none. */
export function stripPlaces(open: number | null): readonly StripPlace[] {
  let before = 0;
  return PASSES.map((_, index) => {
    if (open === null) {
      const share = SHARES[index] ?? 1;
      const place = { at: percent(before), width: percent(share) };
      before += share;
      return place;
    }
    return {
      at:
        index > open
          ? `calc(100cqw - ${PASSES.length - index} * ${NARROW})`
          : `calc(${index} * ${NARROW})`,
      width:
        index === open
          ? `calc(100cqw - ${PASSES.length - 1} * ${NARROW})`
          : NARROW,
    };
  });
}

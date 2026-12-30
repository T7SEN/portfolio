import type { PassId } from "@/engine/story";

/**
 * A picture of each making-of pass on the T7 mark: over its strip until the
 * field has formed the mark there, and for good where the pass is not drawn
 * live (tier 3, calm mode, reduced motion, no script, the soft look, and a
 * pass the tier leaves out, LIVE_PASSES). Captured from the live field with
 * its other stills (public/still). One map, so the capture and the page agree
 * on the names.
 */
export const PASS_STILLS = {
  points: "/still/pass-points.webp",
  velocity: "/still/pass-velocity.webp",
  density: "/still/pass-density.webp",
  glow: "/still/pass-glow.webp",
  final: "/still/pass-final.webp",
} as const satisfies Record<PassId, `/still/${string}`>;

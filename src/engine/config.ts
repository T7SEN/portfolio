// Numbers the controller, the tier decision and the runtime share. The
// desktop particle counts were measured in headed runs on a real GPU on
// 10 Nov 2026 (REQ-TIER-05, docs/test-log.md); one Android phone was
// measured at P7.

export const PARTICLES = {
  tier1: 1_000_000,
  tier2Desktop: 250_000,
  tier2Phone: 100_000,
} as const;

// The tier 1 probe (REQ-TIER-01): the real field runs unseen for about two
// seconds and its frame times decide between tier 1 and tier 2.
export const PROBE = {
  durationMs: 2000,
  // Shader compilation lands in the first frames; they are not counted.
  warmupMs: 500,
  // Tier 1 promises 60 fps (REQ-PERF-06). A median above 20 ms means most
  // frames missed a 60 Hz refresh, so the field belongs on tier 2.
  passMedianMs: 20,
  // Fewer counted frames than this is too few to judge: the field drew at
  // under about 7 fps, or nothing was drawn.
  minFrames: 10,
} as const;

// What a slow probe is held against before tier 1 is given up (REQ-TIER-01).
// The probe reads the time between frames, so a 30 Hz screen, or a browser
// saving power, reads as a slow GPU. The field is paused and the browser's
// own frames are timed: as slow as the field's, the screen is the limit.
export const SCREEN_CHECK = {
  durationMs: 500,
  // The field's last frames may still be on their way to the screen.
  warmupMs: 100,
  // Fewer counted frames than this is a page held up by something else, not
  // a screen: the 400 ms counted hold nine at 24 Hz.
  minFrames: 6,
  // The field's frames may take this many times as long and still count as
  // the screen's own.
  sameFrame: 1.1,
} as const;

/** How often a frameRate event goes out while the field runs. */
export const FRAME_RATE_INTERVAL_MS = 1000;

/** Bytes per particle in one storage buffer: three pads vec3 to vec4. */
export const BYTES_PER_PARTICLE = 16;

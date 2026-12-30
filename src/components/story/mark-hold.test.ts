import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MARK_FORM_MS } from "@/engine/story";

import {
  createMarkHold,
  DRAWN_IN,
  DRAWN_OUT,
  PICTURE_AWAY_MS,
  type MarkHold,
} from "./mark-hold";

const FRAME_MS = 1000 / 60;

let frames: Map<number, (time: number) => void>;
let clock: number;
let states: Array<string | null>;
let released: number;
let hold: MarkHold;

/** Runs this many animation frames, each this long after the last. */
function run(count: number, frameMs = FRAME_MS) {
  for (let i = 0; i < count; i += 1) {
    clock += frameMs;
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback(clock);
  }
}

// The first frame gives the clock its start, and rounding takes one more.
const FORMING_FRAMES = Math.ceil(MARK_FORM_MS / FRAME_MS) + 2;

beforeEach(() => {
  vi.useFakeTimers();
  frames = new Map();
  clock = 1000;
  states = [];
  released = 0;
  let last = 0;
  hold = createMarkHold({
    mark: (state) => states.push(state),
    onRelease: () => {
      released += 1;
    },
    frame: (callback) => {
      last += 1;
      frames.set(last, callback);
      return last;
    },
    cancelFrame: (id) => frames.delete(id),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the pictures and the live mark", () => {
  it("REQ-ENG-09 the mark counts as formed only once it has had its time", () => {
    expect(hold.isHeld()).toBe(false);
    hold.update(true, true);
    expect(hold.isHeld()).toBe(true);
    run(FORMING_FRAMES - 3);
    expect(states).toEqual([]);
    run(3);
    expect(states).toEqual([DRAWN_IN]);
    // Formed: nothing more to wait for.
    expect(frames.size).toBe(0);
    hold.update(true, true);
    expect(states).toEqual([DRAWN_IN]);
  });

  it("REQ-ENG-09 on a device that draws slowly the wait is as much longer as the mark takes, since a long frame counts for the field's own longest step", () => {
    hold.update(true, true);
    // At 10 frames a second a frame moves the field a thirtieth of a second.
    run(Math.floor((MARK_FORM_MS * 30) / 1000), 100);
    expect(states).toEqual([]);
    run(2, 100);
    expect(states).toEqual([DRAWN_IN]);
  });

  it("REQ-ENG-09 a formed mark is marked as going first, and only then does the field let it go", () => {
    hold.update(true, true);
    run(FORMING_FRAMES);
    hold.update(false, true);
    expect(states.at(-1)).toBe(DRAWN_OUT);
    expect(hold.isHeld()).toBe(true);
    vi.advanceTimersByTime(PICTURE_AWAY_MS - 1);
    expect(hold.isHeld()).toBe(true);
    expect(released).toBe(0);
    vi.advanceTimersByTime(1);
    expect(hold.isHeld()).toBe(false);
    expect(states).toEqual([DRAWN_IN, DRAWN_OUT, null]);
    expect(released).toBe(1);
  });

  it("REQ-ENG-09 REQ-NAV-05 with no picture beside the live strips a formed mark is let go at once, for an egg too", () => {
    hold.update(true, false);
    run(FORMING_FRAMES);
    hold.update(false, false);
    expect(hold.isHeld()).toBe(false);
    expect(states).toEqual([DRAWN_IN, null]);
    expect(vi.getTimerCount()).toBe(0);

    hold.update(true, false);
    run(FORMING_FRAMES);
    hold.interrupt(1000);
    expect(hold.isHeld()).toBe(false);
    expect(released).toBe(1);
  });

  it("REQ-ENG-09 a frame that comes back while its mark is going has it again, still whole", () => {
    hold.update(true, true);
    run(FORMING_FRAMES);
    hold.update(false, true);
    vi.advanceTimersByTime(PICTURE_AWAY_MS / 2);
    hold.update(true, true);
    expect(states).toEqual([DRAWN_IN, DRAWN_OUT, DRAWN_IN]);
    vi.runAllTimers();
    expect(hold.isHeld()).toBe(true);
    expect(released).toBe(0);
  });

  it("REQ-ENG-09 a frame that leaves before its mark has formed never showed it: let go at once, and the next visit waits the whole time again", () => {
    hold.update(true, true);
    run(FORMING_FRAMES - 5);
    hold.update(false, true);
    expect(hold.isHeld()).toBe(false);
    expect(frames.size).toBe(0);
    expect(states).not.toContain(DRAWN_IN);
    hold.update(true, true);
    run(FORMING_FRAMES - 5);
    expect(states).not.toContain(DRAWN_IN);
    run(5);
    expect(states.at(-1)).toBe(DRAWN_IN);
  });

  it("REQ-ENG-09 REQ-NAV-05 an egg has the mark let go for as long as it plays, and the mark then has its whole time to form again", () => {
    hold.update(true, true);
    run(FORMING_FRAMES);
    hold.interrupt(1000);
    expect(states.at(-1)).toBe(DRAWN_OUT);
    // The page goes on asking for the mark on every scroll.
    hold.update(true, true);
    expect(states.at(-1)).toBe(DRAWN_OUT);
    vi.advanceTimersByTime(PICTURE_AWAY_MS);
    expect(hold.isHeld()).toBe(false);
    expect(released).toBe(1);
    hold.update(true, true);
    expect(hold.isHeld()).toBe(false);
    run(Math.ceil(1000 / FRAME_MS) + 2);
    expect(released).toBe(2);
    hold.update(true, true);
    expect(hold.isHeld()).toBe(true);
    run(FORMING_FRAMES - 3);
    expect(states.at(-1)).toBeNull();
    run(3);
    expect(states.at(-1)).toBe(DRAWN_IN);
  });

  it("REQ-ENG-09 REQ-NAV-05 an egg while the mark still forms lets it go at once, and one begun elsewhere holds the next visit back", () => {
    hold.update(true, true);
    run(5);
    hold.interrupt(1000);
    expect(hold.isHeld()).toBe(false);
    expect(released).toBe(1);

    // A second egg starts the wait again.
    run(30);
    hold.interrupt(1000);
    run(40);
    hold.update(true, true);
    expect(hold.isHeld()).toBe(false);
    run(25);
    hold.update(true, true);
    expect(hold.isHeld()).toBe(true);
    expect(states).toEqual([null]);

    hold.interrupt(1000);
    hold.stop();
    expect(frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("REQ-ENG-07 REQ-A11Y-04 a drop at any moment takes the mark off the viewer and leaves no frame or timer behind", () => {
    hold.drop();
    expect(states).toEqual([]);

    hold.update(true, true);
    run(5);
    hold.drop();
    expect(hold.isHeld()).toBe(false);

    hold.update(true, true);
    run(FORMING_FRAMES);
    hold.drop();
    expect(states.at(-1)).toBeNull();

    hold.update(true, true);
    run(FORMING_FRAMES);
    hold.update(false, true);
    hold.drop();
    expect(states.at(-1)).toBeNull();
    expect(frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers();
    expect(released).toBe(0);
  });
});
